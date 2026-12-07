// Herdsidian's pane header: a restyled clone of Herdr's shipped `pane` mod (0.1.10), for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "herdsidian-pane" } } } }
// Shows the agent's name or the terminal's title, the folder, and the agent's status;
// buttons split, zoom and close this pane. A 14 px program icon leads the title. Props from the app: { pane, terminal }.
// Click: focus the pane. Colors come from theme() through ./tokens.js (ADR-0001).

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home } from "herdr";
import { tokens, RADIUS } from "./tokens.js";
import { icon, statusMark, needsPill, workingBar } from "./ui.js";

// The pane card's corner radius. Must match "radius" in layouts/herdsidian.json (a test checks it).
export const PANE_RADIUS = 8;
// The working bar stops this far from each side: where the corner's curve meets the bar's 2 rows.
// overflow_hidden clips to a rectangle, so the bar cannot reach further without poking out.
export const BAR_INSET = PANE_RADIUS / 2;

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init() { this.hovered = false; this.width = 0; }

  // The header's width, for the working bar's loop. Always stored; redraws only when it
  // changed and this pane is working (only then does the width show).
  resized(size, cx) {
    if (size.width === this.width) return;
    this.width = size.width;
    if (this.me()?.status === "working") cx.notify();
  }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, k, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(RADIUS.control)
      .text_color(t.muted)
      .hover((s) => s.bg(k.pill).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/herdsidian-pane/${icon}.svg`).size(14));
  }

  render() {
    const t = theme();
    const k = tokens(t);
    const p = this.me();
    if (!p) return div();
    const name = ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const st = p.status;
    const pane = p.pane;
    const bar = st === "working" ? workingBar(t, k, this.width, BAR_INSET) : null;
    return h_flex()
      .id(`pane-head-${pane}`)
      .relative()
      .size_full()
      .on_size_change((size, cx) => this.resized(size, cx))
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.surface) // the pane frame's color; the layout makes `background` transparent
      .border_t(1)
      .border_color(k.highlight)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(p.program?.icon), el => el.child(icon(p.program, 14, t.muted)))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.muted).child(folder(p.cwd)))
      .when(bar, el => el.child(bar))
      // Working shows the bar instead of a mark.
      .when(st === "done", el => el.child(statusMark(t, st, 12, "pane", "herdsidian-pane")))
      .when(st === "blocked", el => el.child(needsPill(t, k, "pane", "herdsidian-pane")))
      .when(this.hovered, el => el
        .child(this.button(t, k, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, k, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, k, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, k, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
