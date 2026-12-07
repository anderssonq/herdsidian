// Herdsidian's toolbar: a restyled clone of Herdr's shipped `tabs` mod (0.1.10).
// Flat tabs on the gutter's sheet, +, the right-sidebar toggle and the window buttons.
// Colors come from theme() through ./tokens.js (ADR-0001). The drag / rename / menu
// code is the shipped code; only the render chain is restyled.
// This mod also routes the right-sidebar keys (⇧⌘E, ⇧⌘G, ⇧⌘H, ⌘⇧O) and the palette rows to the sidebar,
// and migrates a 1.12 layout file once (ADR-0022).
// A second copy, the layout's floating `herdsidian-router` (props.router), draws nothing and does these
// always-on jobs while the work column is hidden (full width, ADR-0014).

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, setShared, layout, settings, keys, nextCommand, appHome, readTextFile, writeTextFile, props } from "herdr";
import { CLEAR, RADIUS, alpha, tokens } from "./tokens.js";
import { gutterColor, gutterOf, syncGutter } from "./glass.js";
import { icon, statusMark } from "./ui.js";
import { find } from "./layout.js";
import { isOldShape, syncLayout } from "./layout-migrate.js";
import { SIDEBAR_TABS, keyHint, showKeyHint } from "./keys.js";
import { SIDEBAR_STORE, SIDEBAR_LAYOUT_STORE, SIDEBAR_HIDDEN_STORE, SIDEBAR_FULL_STORE, readHidden, resolveSidebar, routeTab, fullOff, fullState } from "./sidebar.js";
import { RELEASE_STORE, hasLegacyStores, releaseGate, releaseOverlay } from "./release.js";
import { settings as herdsidianSettings } from "./settings.js"; // herdr has its own settings()
import { pillBox, pillSnap } from "./pill.js";

const SLIDE = { duration: 180, easing: "ease-out" };
const TAB_GAP = 4; // px between two tabs, also in the sliding pill's box
// How long the theme must stay the same before the gutter is written: the theme menu previews on hover.
const GUTTER_SETTLE = 800;
// The layout migration's tries for one live tree: the first write and 3 retries after a lost swap.
const MIGRATE_TRIES = 4;

const workHidden = () => find(layout(), "work")?.hidden === true;

// The sizes the snap limit reads, in layout px (viewport_size() is in screen px).
function sizes() {
  const s = settings(), zoom = s?.zoom || 1;
  const viewport = globalThis.window?.viewport_size?.()?.width;
  return { viewport: typeof viewport === "number" ? viewport / zoom : null, fontSize: s?.font_size, cellWidth: s?.terminal_cell_width };
}

const fullNow = () => fullState(layout(), shared(SIDEBAR_FULL_STORE), sizes());

// What the settle reads of the tree (H, W and the block's size): the same one is not run twice in a row.
function settleKey() {
  const block = find(layout(), "herdsidian");
  return JSON.stringify([block?.hidden === true, workHidden(), block?.size ?? null]);
}

export default class Tabs extends View {
  init(_props, cx) {
    this.router = Boolean(props()?.router);
    this.settleQueued = false;
    this.settled = null; // settleKey() of the last settle run
    this.pressed = null;
    this.hovered = null; // the tab under the pointer: where the "modifier" key hint shows
    this.sizes = new Map(); // tab id -> painted width in px, from on_size_change
    this.pill = null; // the last frame drawn: { space, ids, active, box, sizesKey, switchedAt, snap }
    this.gutter = null; // window glass on: "<layout>\n<gutter color>" the layout file should have, else null
    this.gutterShown = null; // the gutter color layout() had on the last frame
    this.gutterBusy = false;
    this.gutterWriting = false; // syncGutter is reading or writing the file: no migration starts meanwhile
    this.migration = null; // "<layout>\n<live tree>" the tries left count for
    this.migrationTries = 0;
    this.migrating = null; // the running migration, which the gutter task waits for
    this.gateQueued = false; // the start gate runs once per copy (ADR-0012)
    // keys.json "layout:herdsidian": cmd-shift-e / cmd-shift-g / cmd-shift-h / cmd-shift-o -> herdsidian-tabs.files | changes | git | notes.
    // The palette rows run the same commands.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (SIDEBAR_TABS.includes(c) && this.routes()) this.route(c);
        cx.notify();
      }
    });
  }

  // Exactly one copy routes, whatever Herdr delivers: the toolbar while work is shown, the router while it is hidden.
  routes() {
    return this.router === workHidden();
  }

  // The sidebar block hides on its own tab, shows when hidden, and only switches tab otherwise.
  // A hidden tab's key does nothing. When the stored tab is hidden, the drawn tab is the first enabled one.
  route(want) {
    const block = find(layout(), "herdsidian");
    const stored = shared(SIDEBAR_STORE);
    const hiddenRaw = shared(SIDEBAR_HIDDEN_STORE);
    if (readHidden(hiddenRaw).includes(want)) return;
    const drawn = resolveSidebar(stored, shared(SIDEBAR_LAYOUT_STORE), hiddenRaw).tab;
    const r = routeTab({ hidden: !block || Boolean(block.hidden), tab: drawn }, want);
    if (r.tab !== stored?.tab) setShared(SIDEBAR_STORE, { tab: r.tab });
    // A hide in full width leaves it first, in the same turn, so no empty window is drawn (AC25).
    if (r.commands.some(([name]) => name === "layout.hide") && fullNow().on) this.leaveFull();
    for (const [name, args] of r.commands) run(name, args);
  }

  // The fullOff commands, then the record is cleared.
  leaveFull() {
    const off = fullOff(layout(), shared(SIDEBAR_FULL_STORE));
    if (!off) return;
    for (const [name, args] of off.commands) run(name, args);
    setShared(SIDEBAR_FULL_STORE, null);
  }

  // The router copy's net: work hidden but the sidebar no longer full (hidden by a key, or dragged to a px) ->
  // the window comes back (ADR-0013). Deferred one turn and read again, so a full width turned on meanwhile stays.
  settleFull(cx) {
    const key = settleKey();
    if (!fullNow().settle) { this.settled = null; return; }
    if (this.settleQueued || key === this.settled) return;
    this.settleQueued = true;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      this.settleQueued = false;
      const now = fullNow(), nowKey = settleKey();
      if (!now.settle || nowKey === this.settled) return;
      this.settled = nowKey;
      for (const [name, args] of now.settle.commands) run(name, args);
      if (shared(SIDEBAR_FULL_STORE) != null) setShared(SIDEBAR_FULL_STORE, null);
    });
  }

  // The start gate: once per copy, after the first render that finds the herdsidian block (hidden or not).
  // Deferred one turn; read, decide, write the record and open the window in one synchronous turn, record first.
  checkRelease(cx) {
    if (this.gateQueued || !find(layout(), "herdsidian")) return;
    this.gateQueued = true;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const gate = releaseGate({ record: shared(RELEASE_STORE), existing: hasLegacyStores(shared) });
      if (gate.record) setShared(RELEASE_STORE, gate.record);
      if (gate.open) openOverlay(releaseOverlay(gate.open));
    });
  }

  // ADR-0022: while the live layout still has the 1.12 status bar, the layout file is migrated in place with
  // the compare-and-swap write; never layout.set, never layouts/.state/. The file is read once per live tree;
  // a lost swap is tried again on a later frame, 3 times at most. A new live tree gets a new budget.
  migrate(layoutName, cx) {
    const tree = layout();
    if (!layoutName || !isOldShape(tree)) return;
    const key = `${layoutName}\n${JSON.stringify(tree)}`;
    if (key !== this.migration) {
      this.migration = key;
      this.migrationTries = MIGRATE_TRIES;
    }
    if (this.migrating || this.gutterWriting || this.migrationTries === 0) return;
    this.migrationTries -= 1;
    this.migrating = new Promise((done) => cx.spawn(async () => {
      try {
        const result = await syncLayout({ path: `${appHome()}/layouts/${layoutName}.json`, read: readTextFile, write: writeTextFile });
        if (result !== "lost" && this.migration === key) this.migrationTries = 0;
      } finally {
        this.migrating = null;
        done();
      }
    }));
  }

  // Window glass on: the gutter around the panes is the sidebar's glass sheet, written in the layout file as
  // a full hex (a theme name there cannot carry alpha), so it is rewritten when the theme changes. This mod
  // does it because the toolbar is always shown. One task at a time; it waits until the theme settles.
  // The gutter the layout shows now is part of what is watched, so a layout file replaced from outside
  // (an update, an editor) or a write that lost to another one is put right on the next frame.
  // It waits for a running layout migration, so the two writes to the file never cross (ADR-0022).
  keepGutter(t, layoutName, cx) {
    const want = t.background === CLEAR && layoutName ? `${layoutName}\n${gutterColor(t)}` : null;
    const shown = want ? gutterOf(layout()) : null;
    if (want === this.gutter && shown === this.gutterShown) return;
    this.gutter = want;
    this.gutterShown = shown;
    if (!want || this.gutterBusy) return;
    this.gutterBusy = true;
    cx.spawn(async (cx) => {
      try {
        let done;
        do {
          done = this.gutter;
          await cx.sleep(GUTTER_SETTLE);
          while (this.migrating) await this.migrating;
          if (!done || done !== this.gutter) continue;
          const [name, color] = done.split("\n");
          this.gutterWriting = true;
          await syncGutter({ path: `${appHome()}/layouts/${name}.json`, color, read: readTextFile, write: writeTextFile });
          this.gutterWriting = false;
        } while (done !== this.gutter);
      } finally {
        this.gutterBusy = false;
        this.gutterWriting = false;
      }
    });
  }

  render(cx) {
    const t = theme();
    // Exactly one copy migrates the layout file and keeps the gutter: the one that routes. The migration first.
    const fileHere = this.routes();
    const keepFile = () => {
      this.migrate(shared("layout"), cx);
      this.keepGutter(t, shared("layout"), cx);
    };
    if (this.router) {
      if (fileHere) keepFile();
      this.checkRelease(cx);
      this.settleFull(cx);
      return div();
    }
    const k = tokens(t);
    if (fileHere) keepFile();
    this.checkRelease(cx);
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const stop = (_e, cx) => cx.stop_propagation();
    // Tooltips name the key that does the same, when one is bound (keys.json).
    const bindings = keys(), layoutName = shared("layout");
    const hint = action => keyHint(bindings, action, layoutName);
    // settings.keyHints (⌘K → Settings): inline keys beside buttons only for "always";
    // tooltips carry the key for "always" and "modifier" (hover is the fallback), never for "off".
    const hints = herdsidianSettings().keyHints;
    const shownHint = hints === "always" ? hint : () => null;
    const tipFor = (label, action) => { const key = hints === "off" ? null : hint(action); return key ? `${label}  ${key}` : label; };
    // An icon with its key beside it, always shown (New, Files, Changes).
    const keyed = (icon, action) => { const key = shownHint(action);
      return h_flex().gap(6).items_center().child(icon).when(Boolean(key), el => el.child(div().text_size(11).child(key))); };
    const hover = s => s.bg(k.pill).text_color(t.foreground);
    // A 30 px muted icon button.
    const button = (id, label, action, tip = null) => div().id(id).h(30).min_w(30).px(7).flex_none().flex().items_center().justify_center().rounded(RADIUS.control)
      .text_color(t.muted).cursor_pointer().hover(hover)
      .when(tip, el => el.tooltip(tip))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // The sliding pill sits behind the active tab once every width up to it is known (see pill.js).
    const ids = shown.map(c => c.id);
    for (const id of this.sizes.keys()) if (!ids.includes(id)) this.sizes.delete(id);
    const activeId = shown.find(c => c.active)?.id ?? null;
    const box = pillBox(ids, this.sizes, activeId, TAB_GAP);
    const frame = { space: space?.id ?? null, ids, active: activeId, box, sizesKey: ids.map(id => this.sizes.get(id)).join(",") };
    const before = this.pill;
    if (before && before.space === frame.space && before.active === frame.active && before.sizesKey === frame.sizesKey
      && before.ids.length === ids.length && before.ids.every((id, n) => id === ids[n])) {
      this.pill = before; // nothing moved: keep the last decision so a slide in flight is not cut
    } else {
      const now = Date.now();
      frame.switchedAt = !before || before.active !== activeId ? now : before.switchedAt;
      frame.snap = pillSnap(before, frame, now);
      this.pill = frame;
    }
    const pill = this.pill;
    const clear = alpha(t.foreground, 0);
    // The raised surface (the pill, or the active tab before the pill can be placed): a 1 px line edge and,
    // as a child (one border_color per element), the 1 px top highlight clear of the rounded corners.
    const raised = el => el.bg(t.raised).border(1).border_color(k.line)
      .child(div().absolute().top(0).left(RADIUS.card).right(RADIUS.card).h(1).bg(k.highlight));
    const item = (c, i) => {
      const mine = panes().filter(p => p.tab === c.id);
      const program = (mine.find(p => p.program?.agent) ?? mine[0])?.program;
      const name = /^tb\d+$/.test(c.name) ? program?.name ?? "Terminal" : c.name;
      // The ⌘N key: every tab for "always", the hovered one for "modifier", none for "off" (V5).
      const key = c.index <= 9 && showKeyHint(hints, this.hovered, c.id)
        ? hint(`tab.select:${c.index}`) : null;
      // Every tab has the 1 px edge, clear when not raised, so a tab keeps its size when the pill takes over.
      return h_flex().id(`tab-${c.id}`).tooltip(tipFor(c.zoomed ? `${name} (zoomed)` : name, `tab.select:${c.index}`)).h(28).px(12).gap(8).rounded(RADIUS.card).items_center().flex_none().relative().text_size(12.8)
        .text_color(c.active ? t.foreground : t.muted)
        .when(!c.active || Boolean(pill.box), el => el.bg(clear).border(1).border_color(clear))
        .when(c.active && !pill.box, raised)
        .on_size_change((size, cx) => {
          const width = size.width / (settings().zoom || 1);
          if (this.sizes.get(c.id) === width) return;
          this.sizes.set(c.id, width);
          cx.notify();
        })
        .when(c.active, el => el.font_medium())
        .when(!c.active, el => el.hover(s => s.bg(k.pill)))
        .on_hover((on, cx) => {
          if (on) this.hovered = c.id;
          else if (this.hovered === c.id) this.hovered = null;
          cx.notify();
        })
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(c.status), el => el.child(statusMark(t, c.status, 12, c.active ? "raised" : "tabs", "herdsidian-tabs", { spin: false })))
        .when(Boolean(program?.icon), el => el.child(icon(program, 14, c.active ? t.foreground : t.muted)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        // The tab's key (see `key`).
        .when(Boolean(key), el => el.child(div().flex_none().text_size(11).text_color(t.muted).child(key)))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.muted).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/herdsidian-tabs/close.svg").size(12))));
    };
    // The pill is the first child so the tabs paint over it; its px box comes from the measured widths.
    const slider = () => raised(div().id("tabs-active-pill").absolute().top(0).h(28).left(pill.box.left).w(pill.box.width)
      .rounded(RADIUS.card))
      .when(!pill.snap, el => el.transition("left", SLIDE).transition("width", SLIDE));
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(16, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 16;
    // The right sidebar toggle: pressed while the block is shown. No key: ⌘⇧O selects Notes, it does not toggle.
    const sidebarBlock = find(root, "herdsidian");
    const sidebarShown = Boolean(sidebarBlock) && !sidebarBlock.hidden;
    const sidebarToggle = div().id("sidebar-toggle").w(30).h(30).flex_none().flex().items_center().justify_center().rounded(RADIUS.control)
      .text_color(sidebarShown ? t.foreground : t.muted).cursor_pointer()
      .when(sidebarShown, el => el.bg(alpha(t.foreground, 0.10)))
      .when(!sidebarShown, el => el.hover(hover))
      .tooltip("Right sidebar")
      .on_mouse_down("left", stop).on_click(() => run("layout.toggle", { id: "herdsidian" }))
      .child(svg("mods/workspace-chrome/panel-right.svg").size(16));
    // The row is the gutter's sheet (L3): k.glass is gutterColor(t) with the glass on. No sheen, no dot texture.
    return h_flex().size_full().min_w(0).overflow_hidden().pr(12).pl(lightsPadding).gap(12).items_center()
      .bg(t.background === CLEAR ? k.glass : t.chrome)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      // No track behind the tabs: tab-bar only holds the scroll.
      .child(h_flex().id("tab-bar").min_w(0).items_center()
        .child(h_flex().id("tab-scroll").flex_1().min_w(0).items_center().gap(TAB_GAP).relative().overflow_x_scrollbar()
          .when(Boolean(pill.box), el => el.child(slider()))
          .children(shown.map(item))))
      .child(button("tab-new", keyed(svg("mods/workspace-chrome/plus.svg").size(16), "tab.new"), () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }), tipFor("New tab", "tab.new")))
      .child(div().flex_1().h_full())
      .child(sidebarToggle)
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/herdsidian-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/herdsidian-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/herdsidian-tabs/win-close.svg").size(16) : svg("mods/herdsidian-tabs/close.svg").size(13), () => run("window.close"))));
  }
}
