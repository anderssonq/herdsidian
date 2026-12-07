// Sidebar brand row (traffic-light inset, Search field, hide-sidebar button, over the top sheen and dot
// texture, 40 px); with props { footer } or { search } it draws nothing. Glass, sheen and dot colors come from
// tokens.js, never from a hex.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, props, keys, shared, window as appWindow } from "herdr";
import { tokens, RADIUS } from "./tokens.js";
import { glow, headerDots, keycap } from "./ui.js";
import { narrow, toggleSidebar } from "./layout.js";
import { keyHint } from "./keys.js";
import { settings } from "./settings.js";

export default class WorkspaceChrome extends View {
  init(initial) { this.initial = initial; }

  render() {
    const t = theme();
    const k = tokens(t);
    const collapsed = narrow();
    const given = props() ?? this.initial ?? {};
    // Transitional for 1.12 layouts not migrated yet (ADR-0022); remove after 1.14.
    // The footer moved to herdsidian-status: this block draws nothing.
    if (given.footer) return div();
    // An old layout's Search block: Search now lives in the brand row.
    if (given.search) return div();
    const hints = settings().keyHints;
    const bound = keyHint(keys(), "mod.open:herdsidian", shared("layout"));
    const macos = appWindow()?.platform === "macos";
    return h_flex().relative().overflow_hidden().size_full().bg(k.glass).pl(collapsed ? 0 : macos ? 84 : 14).pr(collapsed ? 0 : 10).gap(6).items_center()
      .when(collapsed, el => el.justify_center())
      .child(glow(k))
      .child(headerDots(k, "herdsidian-chrome"))
      // The Search field between the traffic-light inset and the toggle; a press or click must not drag the window.
      .when(!collapsed, el => el.child(h_flex().id("sidebar-search").h(26).flex_1().min_w(0).px(8).gap(8).items_center().rounded(RADIUS.card).bg(k.pill)
        .text_size(12.5).text_color(t.muted).hover(s => s.bg(t.hover ?? k.line)).cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); run("mod.open", { name: "herdsidian" }); })
        .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none())
        .child(div().flex_1().min_w(0).truncate().child("Search"))
        .when(hints === "always" && bound, el => el.child(keycap(t, bound)))))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && macos), el => el.child(div().id("sidebar-toggle").size(28).flex_none().flex().items_center().justify_center().rounded(RADIUS.control)
        .text_color(t.muted).hover(s => s.bg(k.pill))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(toggleSidebar)
        .child(svg("mods/workspace-chrome/sidebar.svg").size(15))));
  }
}
