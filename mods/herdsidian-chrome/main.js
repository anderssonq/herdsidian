// Sidebar header (app icon and name, hide-sidebar button, over the top sheen and dot
// texture, 40 px) and the Search row; with props { footer } it draws nothing. Glass, sheen and dot colors come from
// tokens.js, never from a hex.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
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
    if (given.search) {
      const hints = settings().keyHints;
      const bound = keyHint(keys(), "mod.open:herdsidian", shared("layout"));
      const open = () => run("mod.open", { name: "herdsidian" });
      if (collapsed) {
        const tip = hints === "off" || !bound ? "Search" : `Search  ${bound}`;
        return v_flex().size_full().bg(k.glass).items_center().justify_center()
          .child(div().id("sidebar-search").size(28).flex_none().flex().items_center().justify_center().rounded(RADIUS.control)
            .text_color(t.muted).hover(s => s.bg(k.pill)).cursor_pointer().tooltip(tip).on_click(open)
            .child(svg("mods/workspace-chrome/search.svg").size(14)));
      }
      return v_flex().size_full().bg(k.glass).px(8).justify_center()
        .child(h_flex().id("sidebar-search").h(30).flex_none().px(8).gap(10).items_center().rounded(RADIUS.card).bg(k.pill)
          .text_size(13).text_color(t.muted).cursor_pointer().on_click(open)
          .child(svg("mods/workspace-chrome/search.svg").size(14))
          .child(div().flex_1().min_w(0).truncate().child("Search"))
          .when(hints === "always" && bound, el => el.child(keycap(t, bound))));
    }
    const macos = appWindow()?.platform === "macos";
    return h_flex().relative().overflow_hidden().size_full().bg(k.glass).pl(collapsed ? 0 : macos ? 84 : 14).pr(collapsed ? 0 : 10).items_center()
      .when(collapsed, el => el.justify_center())
      .child(glow(k))
      .child(headerDots(k, "herdsidian-chrome"))
      // The app icon, then the name, beside the macOS traffic lights (or at the left edge elsewhere).
      .when(!collapsed, el => el.child(image("mods/herdsidian-chrome/herdsidian.svg").size(18).flex_none().mr(7)))
      .when(!collapsed, el => el.child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color(t.muted).child("Herdsidian")))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && macos), el => el.child(div().id("sidebar-toggle").size(28).flex_none().flex().items_center().justify_center().rounded(RADIUS.control)
        .text_color(t.muted).hover(s => s.bg(k.pill))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(toggleSidebar)
        .child(svg("mods/workspace-chrome/sidebar.svg").size(15))));
  }
}
