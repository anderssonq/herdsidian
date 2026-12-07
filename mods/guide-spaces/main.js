// Workspace spaces: stable colored avatars, worktrees under their checkout, grouped by
// machine when more than one is known. After a space's name, the repo its first terminal
// is in now: its branch and ahead/behind sit in the row tooltip, ahead/behind also as pills
// on the row; the selected row also shows its branch as a chip. A space speaks up only when it is blocked or done: a status mark on the full row
// (blocked only), in the narrow rail (both); the full agent state lives in the agents list. Click to switch, right-click for its menu, drag to reorder.
// Hover a row for its Archive button; archived spaces wait in a folded Archived section (never closed).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, keys } from "herdr";
import { tokens, alpha, markLetter, RADIUS } from "./tokens.js";
import { narrow } from "./layout.js";
import { keycap, statusMark } from "./ui.js";
import { settings } from "./settings.js";
import { showKeyHint, keyHint } from "./keys.js";
import { ARCHIVE_KEY, readArchive, withArchived, withoutArchived, prunedSpaces, endIndex, restoreIndex, stray } from "./archive.js";

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 32);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// The row tooltip: "<repo> · <branch> · ↑2 ↓1 · ⌃N". The branch always; the repo only when
// unusual (not in a worktree row, not when the name already says it); a part that does not
// apply is left out. `hint`: the key (already formatted) or "".
export function spaceTip(g, { tree, name, hint }) {
  const same = (a) => a.toLowerCase() === name.toLowerCase();
  const parts = [];
  if (g) {
    if (!tree && !same(g.name)) parts.push(g.name);
    parts.push(g.branch ?? "detached");
    const counts = [g.ahead > 0 ? `↑${g.ahead}` : "", g.behind > 0 ? `↓${g.behind}` : ""].filter(Boolean).join(" ");
    if (counts) parts.push(counts);
  }
  if (hint) parts.push(hint);
  return parts.join(" · ");
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Set(); // local repos' git folders
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.hovered = null; // the row under the pointer: where the "modifier" key hint shows
    this.over = null;
    this.machines = [];
    this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]"));
    this.sectionFolded = false; // the Spaces chevron: rows hidden, per copy
    this.archivedOpen = false; // the Archived header: folded at every start
    this.putBack = new Set(); // space ids already moved back before the archived ones: never asked again (another screen may disagree)
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // `git status` walks the whole tree, on another machine a process there:
    // only when its answer could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    this.tidy(sp);
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id))) cx.notify();
  }

  // From a task, never from render: drops archived ids of spaces that are gone, and puts a visible space
  // that landed after the archived ones (a new space, a move on another screen) back before them.
  tidy(sp) {
    const store = readArchive(shared(ARCHIVE_KEY));
    const ms = machines();
    const pruned = prunedSpaces(store, ms, sp);
    if (pruned !== store) setShared(ARCHIVE_KEY, pruned);
    // Same rule as the archived ids: forget a put-back id only when its machine is ready and the space is gone,
    // so a remote reconnect does not move it again.
    const kept = prunedSpaces({ spaces: [...this.putBack], agents: [] }, ms, sp).spaces;
    if (kept.length !== this.putBack.size) this.putBack = new Set(kept);
    const back = stray(sp, pruned.spaces, this.putBack);
    if (back) {
      this.putBack.add(back.id);
      run("space.move", back);
    }
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        for (const key of keys) await this.check(key, cx);
      }
      const used = new Set(Object.values(this.git).filter(Boolean).map((g) => JSON.parse(g.repo)).filter(([on]) => !on).map(([, repo]) => repo));
      for (const repo of this.watching) if (!used.has(repo)) this.watching.delete(repo);
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // No optional locks: a status that touched the index would wake the watch again.
      // Writes nothing under .git (index lock, fsmonitor cookie): watch() would wake on it.
      const r = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v2", "--branch"], { cwd, on });
      if (r.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.stderr)) this.unsure.add(key);
        this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
      const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on });
      const repo = common.stdout.trim();
      const name = repo.endsWith("/.git") ? base(repo.slice(0, -5)) : base(repo).replace(/\.git$/, "");
      const info = { name, branch: null, ahead: 0, behind: 0, repo: JSON.stringify([on, repo]), linked: repo !== `${top.stdout.trim()}/.git` };
      for (const line of r.stdout.split("\n")) {
        if (line.startsWith("# branch.head ")) info.branch = line.slice(14);
        else if (line.startsWith("# branch.ab ")) {
          const [a, b] = line.slice(12).split(" ");
          info.ahead = Math.abs(parseInt(a, 10)) || 0;
          info.behind = Math.abs(parseInt(b, 10)) || 0;
        }
      }
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    this.watching.add(repo);
    cx.spawn(async (cx) => {
      try {
        while (this.watching.has(repo)) {
          await watchFolder(repo);
          const mine = JSON.stringify([null, repo]);
          if (this.watching.has(repo)) this.refreshGit(Object.keys(this.git).filter((k) => this.git[k]?.repo === mine), cx);
        }
      } catch { this.watching.delete(repo); }
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  // `hidden`: the archived space ids, read once per render.
  ordered(hidden) {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null })).filter((r) => this.shown.has(r.w.id) && !hidden.has(r.w.id));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    return out;
  }

  // Archived spaces, flat, in list order.
  archivedRows(hidden) {
    const ps = panes();
    return spaces().map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null, tree: null })).filter((r) => this.shown.has(r.w.id) && hidden.has(r.w.id));
  }

  archive(w) {
    setShared(ARCHIVE_KEY, withArchived(shared(ARCHIVE_KEY), "spaces", w.id));
    run("space.move", { id: w.id, index: endIndex(spaces(), w.id) });
  }

  restore(w) {
    const store = withoutArchived(shared(ARCHIVE_KEY), "spaces", w.id);
    setShared(ARCHIVE_KEY, store);
    run("space.move", { id: w.id, index: restoreIndex(spaces(), store.spaces, w.id) });
  }

  // The Archived section after the last machine group: a header (count, the blocked mark), rows when open.
  archivedSection(t, hidden) {
    const rows = this.archivedRows(hidden);
    if (!rows.length) return [];
    const k = tokens(t);
    const head = h_flex().id("spaces-archived").h(26).flex_none().px(8).gap(7).items_center().text_size(11).text_color(t.muted)
      .cursor_pointer().hover(s => s.bg(k.pill))
      .on_click((_e, cx) => { this.archivedOpen = !this.archivedOpen; cx.notify(); })
      .child(svg(`mods/workspace-chrome/chevron-${this.archivedOpen ? "down" : "right"}.svg`).size(11).flex_none())
      .child(svg("mods/workspace-chrome/archive.svg").size(13).flex_none())
      .child(div().flex_1().truncate().child("Archived"))
      .when(rows.some((r) => r.w.status === "blocked"), el => el.child(statusMark(t, "blocked", 11, "sidebar", "guide-spaces")))
      .child(div().flex_none().child(String(rows.length)));
    return [head, ...(this.archivedOpen ? rows.map((r) => this.row(r, t, true)) : [])];
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed, hidden) {
    const k = tokens(t);
    const rows = this.ordered(hidden);
    const draw = (r) => (collapsed ? this.compact(r, t) : this.row(r, t));
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => div().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(8).text_size(12).text_color(t.muted).child(collapsed ? "…" : "Loading…");
    if (!remote.length) return loading(null) && !rows.length ? [loadingRow(null)] : rows.map(draw);
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const machine = this.machines.find(k => k.name === m);
      const connected = !m || machine?.state === "connected";
      const folded = this.folded.has(m);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 2 : 8).gap(7).items_center().text_size(11).text_color(t.muted)
        .cursor_pointer().hover(s => s.bg(k.pill))
        .on_click((_e, cx) => {
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none())
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(RADIUS.control).hover(s => s.bg(k.pill).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", m ? { machine: m } : {}); }).child("+")))
          .child(div().size(6).rounded_full().flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(8).gap(7).items_center().rounded(RADIUS.card)
        .text_size(12).text_color(t.muted).hover(s => s.bg(k.pill).text_color(t.foreground))
        .on_click(() => run("space.new", m ? { machine: m } : {}))
        .child(svg("mods/workspace-chrome/plus.svg").size(12)).when(!collapsed, el => el.child("New space there"));
      return [head, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : empty])];
    });
  }

  // Right of the name: ahead/behind pills, the blocked mark, and the key cap: on every row for
  // "always", on the hovered row for "modifier" (a mod cannot see modifier keys), never for "off".
  // The hovered row swaps its pills for the archive button (restore, in Archived); an archived row has no key cap.
  signals({ w, i, g, archived }, t) {
    const hints = settings().keyHints;
    const cap = !archived && i < 9 && showKeyHint(hints, this.hovered, w.id);
    const hot = this.hovered === w.id;
    const pill = (text, c) => div().flex_none().h(18).px(6).rounded(RADIUS.control).flex().items_center().text_size(11).text_color(c).bg(alpha(c, 0.16)).child(text);
    return h_flex().flex_none().gap(5).items_center()
      .when(!hot && Boolean(g) && g.ahead > 0, (el) => el.child(pill(`\u2191${g.ahead}`, t.ansi2)))
      .when(!hot && Boolean(g) && g.behind > 0, (el) => el.child(pill(`\u2193${g.behind}`, t.ansi1)))
      .when(w.status === "blocked", (el) => el.child(statusMark(t, "blocked", 11, "sidebar", "guide-spaces")))
      .when(hot, (el) => el.child(this.rowButton(w, archived, t)))
      .when(cap, (el) => el.child(keycap(t, `\u2303${i + 1}`)));
  }

  // Archive or restore. The row selects on mouse up and starts a drag on mouse down, so the button stops all three.
  rowButton(w, archived, t) {
    const k = tokens(t);
    return div().id(`space-${archived ? "restore" : "archive"}-${w.id}`).flex_none().p(2).rounded(RADIUS.control).text_color(t.muted).cursor_pointer()
      .hover((s) => s.bg(k.pill).text_color(t.foreground))
      .tooltip(archived ? "Restore" : "Archive")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_up("left", (_e, cx) => {
        cx.stop_propagation();
        // The row never sees this mouse up: a drag released here ends here.
        this.pressed = this.over = null;
        cx.notify();
      })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        archived ? this.restore(w) : this.archive(w);
        // The row moves away from under the pointer, and no hover-out comes.
        this.hovered = null;
        cx.notify();
      })
      .child(svg(archived ? "mods/guide-spaces/archive-restore.svg" : "mods/workspace-chrome/archive.svg").size(13));
  }

  row({ w, i, g, tree }, t, archived = false) {
    const on = w.active;
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = /^#[0-9a-f]{6}/i.test(color) ? color : MARK[color] ?? t[color] ?? t.accent;
    const k = tokens(t);
    const tip = spaceTip(g, { tree, name: w.name, hint: !archived && i < 9 && settings().keyHints !== "off" ? `⌃${i + 1}` : "" });
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(RADIUS.card)
      .when(on, (el) => el.bg(k.accentSoft))
      .when(!on, (el) => el.hover((s) => (archived ? s.bg(k.pill).opacity(1) : s.bg(k.pill))))
      .when(archived && !on, (el) => el.opacity(0.6))
      .when(!archived && this.pressed === i && this.over !== i, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === i && this.pressed !== i, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(this.pressed < i, line => line.bottom(0))
          .when(this.pressed > i, line => line.top(0)),
      ))
      .on_hover((on, cx) => {
        if (on) this.hovered = w.id;
        else if (this.hovered === w.id) this.hovered = null;
        cx.notify();
      })
      .on_mouse_down("left", () => {
        this.pressed = i;
        this.over = i;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces()[this.pressed];
        const over = source && !archived && !this.archivedIds().has(source.id) && (source.machine ?? null) === (w.machine ?? null) ? i : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === i && from !== i && !archived) run("space.move", { id: spaces()[from].id, index: i + 1 });
        else if (from === i) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(10)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(20).flex_none().rounded(RADIUS.control).bg(alpha(fill, 0.2)).items_center().justify_center().text_size(11).font_bold().text_color(markLetter(fill, t)).child([...w.name][0]?.toUpperCase() ?? "?")))
          .child(div().flex_auto().min_w(60).truncate().text_color(t.foreground).when(on, el => el.font_medium()).child(w.name))
          .when(on && Boolean(g?.branch), el => el.child(this.chip(g.branch, t)))
          .child(this.signals({ w, i, g, archived }, t)),
      );
  }

  // The selected row's branch: icon and name, as wide as the name needs up to 90 px. It shrinks
// first (factor 1000, never below its icon); the space name, factor 1, truncates last.
  chip(branch, t) {
    return h_flex().max_w(90).min_w(24).flex_shrink(1000).h(18).px(6).gap(4).items_center().rounded(RADIUS.control).bg(tokens(t).pill).text_size(11).text_color(t.muted)
      .child(svg("mods/workspace-chrome/branch.svg").size(11).flex_none())
      .child(div().min_w(0).truncate().child(branch));
  }

  // The rail's way into the palette: a 28 px icon button above the first row. Tooltip "Search" and its key
  // unless Key hints is off.
  railSearch(t) {
    const chord = settings().keyHints === "off" ? null : keyHint(keys(), "mod.open:herdsidian", shared("layout"));
    return div().id("spaces-rail-search").size(28).flex_none().flex().items_center().justify_center().rounded(RADIUS.control)
      .text_color(t.muted).cursor_pointer().hover((s) => s.bg(tokens(t).pill).text_color(t.foreground))
      .tooltip(chord ? `Search · ${chord}` : "Search")
      .on_click((_e, cx) => { cx.stop_propagation(); run("mod.open", { name: "herdsidian" }); })
      .child(svg("mods/workspace-chrome/search.svg").size(14));
  }

  archivedIds() {
    return new Set(readArchive(shared(ARCHIVE_KEY)).spaces);
  }

  // `i`: the row's place in spaces(), so its number is its ⌃N key.
  compact({ w, i }, t) {
    return h_flex()
      .id(`space-${w.id}`)
      .h(26)
      .flex_none()
      .justify_center()
      .gap(4)
      .when(w.active, (el) => el.bg(t.raised))
      .hover((s) => s.bg(tokens(t).pill))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .when(w.status === "blocked" || w.status === "done", (el) => el.child(statusMark(t, w.status, 11, w.active ? "raised" : "sidebar", "guide-spaces")));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const hidden = this.archivedIds(); // read once per render
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const k = tokens(t);
    const hide = this.sectionFolded && !collapsed;
    return v_flex().size_full().min_h(0).bg(k.glass).text_size(13)
      .child(h_flex().h(24).flex_none().px(8).gap(8).items_center().text_size(11).text_color(t.muted)
        .when(!collapsed, el => el.child(h_flex().id("spaces-fold").gap(4).items_center().cursor_pointer()
          .when(settings().keyHints !== "off", el => el.tooltip("⌃ 1–9 · ⌘⌥[ ⌘⌥]"))
          .on_click((_e, cx) => { this.sectionFolded = !this.sectionFolded; cx.notify(); })
          .child(svg(`mods/workspace-chrome/chevron-${this.sectionFolded ? "right" : "down"}.svg`).size(11).flex_none())
          .child(div().font_semibold().child("Spaces")))
          .child(div().flex_1())
          .child(div().id("spaces-count").flex_none().text_size(11).text_color(t.muted).child(String(sp.filter((s) => !hidden.has(s.id)).length))))
        .when(collapsed, el => el.justify_center())
        .child(div().id("space-new").size(22).flex_none().flex().items_center().justify_center().rounded(RADIUS.control).hover(s => s.bg(k.pill).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14))))
      .when(collapsed, el => el.child(h_flex().flex_none().px(8).child(this.railSearch(t))))
      .child(v_flex().flex_1().min_h(0).px(8).pb(14).overflow_y_scrollbar().mode("always")
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(hide ? [] : [...this.grouped(t, collapsed, hidden), ...(collapsed ? [] : this.archivedSection(t, hidden))]));
  }
}
