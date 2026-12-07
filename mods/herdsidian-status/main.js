// Herdsidian's sidebar footer: the machine, the Usage pill, Add machine and Settings in one 44 px row,
// or Settings alone on the rail. Usage fetches nothing until the pointer first enters the pill (see
// usage.js). Colors come from theme() through ./tokens.js (ADR-0001).

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, focused, props, layout, run, exec, readTextFile, knownAgents, theme, updates } from "herdr";
import { tokens, RADIUS } from "./tokens.js";
import { settings } from "./settings.js";
import { createUsage, providersFrom } from "./usage.js";
import { focusedProgramKey, orderedProviders } from "./usage-status.js";
import { usageCard, usageStatusControl } from "./usage-view.js";
import { find, narrow } from "./layout.js";

// A failed knownAgents() is asked again after these waits, the last one repeating (see loadAgents).
const AGENTS_RETRY_MS = [5000, 15000, 60000, 300000];

export default class Status extends View {
  init(_props, cx) {
    // Usage: no reading is fetched until the pointer first enters the control (the cache is in
    // memory). The agent list loads at init and is retried with backoff while that load fails.
    this.cx = cx;
    this.agents = null; this.agentsFailed = false; this.agentsLoad = null; this.agentsRetries = 0; this.agentsRetryTimer = null;
    this.usage = createUsage({
      exec,
      readTextFile,
      after: (ms, fn) => { const task = this.cx.timer.after(ms, fn); return () => task?.cancel(); },
      onChange: () => this.cx.notify(),
    });
    if (this.shown() && !narrow() && settings().usageInStatus) this.loadAgents();
  }

  // The footer is drawn with props { footer: true }, or with none when the layout has no `status` block.
  // A copy left in the old `status` block (a 1.12 layout not migrated yet) draws nothing and starts nothing.
  // Transitional for 1.12 layouts not migrated yet (ADR-0022); remove after 1.14.
  shown() { return Boolean(props()?.footer) || !find(layout(), "status"); }

  // The installed agents, asked again on every hover (Herdr caches the answer for a minute).
  // A rejection leaves the list empty and `agentsFailed` set, and asks again after 5 s, 15 s, 60 s,
  // then every 300 s (one pending timer; a success resets the steps). A scheduled retry does
  // nothing, and ends the chain, when Usage is off in Settings; a later hover or the lazy
  // load in usageControl starts it again. Never rejects.
  loadAgents() {
    this.agentsLoad ??= (async () => {
      await null; // so the assignment below lands before this clears it
      try { this.agents = await knownAgents(); this.agentsFailed = false; this.agentsRetries = 0; }
      catch {
        this.agents = null; this.agentsFailed = true;
        if (!this.agentsRetryTimer) {
          const wait = AGENTS_RETRY_MS[Math.min(this.agentsRetries++, AGENTS_RETRY_MS.length - 1)];
          this.agentsRetryTimer = this.cx.timer.after(wait, () => {
            this.agentsRetryTimer = null;
            if (settings().usageInStatus) this.loadAgents();
          }) ?? true;
        }
      }
      this.agentsLoad = null;
      this.cx.notify();
    })();
    return this.agentsLoad;
  }

  // The pointer entered the Usage control (or it was clicked): refresh the agents, then fetch what
  // is stale. Does nothing when Usage is off in Settings.
  async hoverUsage(hovered) {
    if (!hovered || !this.usage || !settings().usageInStatus) return;
    await this.loadAgents();
    this.usage.hover(providersFrom(this.agents).map((p) => p.key));
    this.cx.notify();
  }

  // The Usage control, or null when it is off or Usage has not started (no init).
  usageControl(t, k) {
    if (!this.usage || !settings().usageInStatus) return null;
    // Load the agents outside render work: once when Usage was turned on after init, and again
    // when a failed load has no retry pending (the chain ended while Usage was off).
    const idle = this.agents === null && !this.agentsLoad && !this.agentsRetryTimer;
    if (idle && (this.agentsFailed || !this.lazyAgents)) {
      this.lazyAgents = true;
      this.cx.spawn(() => this.loadAgents());
    }
    const programKey = focusedProgramKey(focused(), panes());
    const providers = orderedProviders(providersFrom(this.agents), programKey);
    const view = key => this.usage.view(key);
    return usageStatusControl(t, k, {
      providers, view, now: Date.now(),
      onHover: hovered => { this.hoverUsage(hovered); },
      card: usageCard(t, k, {
        providers, agentsKnown: this.agents !== null, failed: this.agentsFailed, view, now: Date.now(),
        // Tag only when the focused pane itself runs this provider, not for the fallback primary.
        focusedKey: programKey && providers.some(p => p.key === programKey) ? programKey : null,
      }),
    });
  }

  // A 28 px icon button of the footer.
  button(t, k, id, glyph, tooltip, action) {
    return div().id(id).size(28).flex_none().flex().items_center().justify_center().rounded(RADIUS.control)
      .text_color(t.muted).hover((s) => s.bg(k.pill)).cursor_pointer()
      .tooltip(tooltip).on_click(action)
      .child(svg(`mods/workspace-chrome/${glyph}.svg`).size(15));
  }

  render() {
    if (!this.shown()) return div();
    const t = theme();
    const k = tokens(t);
    const space = spaces().find((s) => s.active);
    const machine = space?.machine ?? "This computer";
    const settingsButton = this.button(t, k, "footer-settings", "settings", narrow() ? `Settings · ${machine}` : "Settings", () => run("app.settings"))
      .relative()
      .when(Boolean(updates()?.app?.ready), (el) => el.child(div().absolute().top(5).right(5).size(6).rounded_full().bg(t.accent)));
    if (narrow()) return h_flex().size_full().bg(k.glass).items_center().justify_center().child(settingsButton);
    const usage = this.usageControl(t, k);
    return h_flex().size_full().bg(k.glass).px(8).gap(6).items_center().text_size(12).text_color(t.muted)
      .child(h_flex().flex_1().min_w(0).gap(8).items_center().px(4)
        .child(svg(`mods/workspace-chrome/${space?.machine ? "server" : "monitor"}.svg`).size(13).flex_none())
        .child(div().flex_1().min_w(0).truncate().child(machine)))
      .when(Boolean(usage), (el) => el.child(usage))
      .child(this.button(t, k, "footer-add", "plus", "Add machine", () => run("mod.open", { name: "machine-add" })))
      .child(settingsButton);
  }
}
