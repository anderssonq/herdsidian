// V3: Usage in the sidebar footer (a ring and the percent of the focused pane's provider; the card
// lists the others) and the Needs you pill that left the footer. Pure logic first, then the real status mod against stubs.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, settle, element, walk, findById, svgPaths } from "./support/mod-stubs.js";

const stubs = globalThis.__herdsidianStubs;
const hooks = { knownAgents: async () => [], panes: [], focused: null, agents: [], keys: [] };
stubs["gpui-base"].HoverCard = { new: (id) => element("hovercard", id) };
stubs.herdr.knownAgents = (...args) => hooks.knownAgents(...args);
stubs.herdr.panes = () => hooks.panes;
stubs.herdr.focused = () => hooks.focused;
stubs.herdr.agents = () => hooks.agents;
stubs.herdr.keys = () => hooks.keys;
stubs.herdr.settings = () => ({ theme: "hs_nord_theme" });
const T = { foreground: "#ffffff", muted: "#888888", accent: "#00ff00", blocked: "#ff0000", canvas: "#101010", chrome: "#202020", background: "#101010", raised: "#303030", working: "#0000ff" };
stubs.herdr.theme = () => new Proxy(T, { get: (target, key) => (typeof key === "string" ? target[key] ?? "#808080" : undefined) });

const { default: Status } = await import("../mods/herdsidian-status/main.js");
const { focusedProgramKey, primaryKey, orderedProviders, reading, NO_READING, HIGH_PERCENT } = await import("../mods/herdsidian-status/usage-status.js");
const tokensMod = await import("../mods/herdsidian-status/tokens.js");
const { tokens, RADIUS } = tokensMod;
const k = tokens(T);

const AGENTS = [
  { key: "opencode", name: "opencode", icon: "icons/opencode.svg", tint: true, installed: true },
  { key: "codex", name: "Codex", icon: "icons/codex.svg", tint: true, installed: true },
  { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: true, installed: true },
  { key: "gemini", name: "Gemini", icon: "icons/gemini.svg", tint: true, installed: true },
];
const FAR = "2099-01-01T00:00:00Z";
const claudeBody = (five) => `{"five_hour":{"utilization":${five},"resets_at":"${FAR}"},"seven_day":{"utilization":25.0,"resets_at":"${FAR}"}}\n200`;
const CODEX = '{"timestamp":"2026-10-31T19:45:27.541Z","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":61.0,"window_minutes":300,"resets_at":4102444800},"secondary":{"used_percent":53.0,"window_minutes":10080,"resets_at":4102444800},"plan_type":"plus"}}}';
const OPENCODE = "│Total Cost      $30.95 │\n│Input            4.1M │\n│Output         325.2K │\n";
const ok = (stdout) => ({ code: 0, stdout, stderr: "" });

let calls, claudePercent;
const answering = (command, args) => {
  calls.push([command, args]);
  if (command === "opencode") return Promise.resolve(ok(OPENCODE));
  return Promise.resolve(ok(args[1].includes("curl") ? claudeBody(claudePercent) : CODEX));
};

beforeEach(() => {
  calls = []; claudePercent = 42;
  state.exec = answering; state.runs = []; state.shared = {};
  hooks.knownAgents = async () => AGENTS;
  hooks.panes = []; hooks.focused = null; hooks.agents = []; hooks.keys = [];
});

const focusProgram = (key) => {
  hooks.panes = [{ pane: "p1", terminal: "t1", program: { key } }, { pane: "p2", terminal: "t2", program: { key: "other" } }];
  hooks.focused = { pane: "p1" };
};
const start = async () => {
  const view = new Status(), cx = fakeCx();
  view.init({}, cx);
  await settle();
  return { view, cx };
};
const call = (node, name) => node.calls.find(([n]) => n === name)?.[1][0];
const lastCall = (node, name) => node.calls.filter(([n]) => n === name).at(-1)?.[1][0];
const hovercard = (view) => walk(view.render()).find((n) => n.kind === "hovercard");
const hoverHandler = (card) => call(call(card, "trigger"), "on_hover");
const textsOf = (node, out = []) => {
  if (typeof node === "string") out.push(node);
  else if (node && typeof node === "object" && "kids" in node) {
    for (const kid of node.kids) textsOf(kid, out);
    for (const [name, args] of node.calls) if (name !== "child" && name !== "children") for (const a of args) if (a && typeof a === "object" && "kids" in a) textsOf(a, out);
  }
  return out;
};
const hover = async (view) => { hoverHandler(hovercard(view))(true); await settle(); };
const control = (view) => call(hovercard(view), "trigger");

// ---- pure logic ----

test("focusedProgramKey reads the focused pane's program key from panes() (probe Q4)", () => {
  const panes = [{ pane: "p1", terminal: "t1", program: { key: "claude" } }, { pane: "p2", terminal: "t2", program: { key: "opencode" } }];
  assert.equal(focusedProgramKey({ pane: "p2" }, panes), "opencode");
  assert.equal(focusedProgramKey({ terminal: "t1" }, panes), "claude", "a focus without a pane falls back to the terminal");
  assert.equal(focusedProgramKey({ pane: "p9" }, panes), undefined);
  assert.equal(focusedProgramKey(null, panes), undefined);
  assert.equal(focusedProgramKey({ pane: "p1" }, []), undefined);
});

test("primaryKey: the focused pane's provider when installed, else the first installed in claude, codex, opencode order", () => {
  assert.equal(primaryKey(["claude", "codex", "opencode"], "codex"), "codex");
  assert.equal(primaryKey(["claude", "codex", "opencode"], "opencode"), "opencode");
  assert.equal(primaryKey(["claude", "codex", "opencode"], "zsh"), "claude");
  assert.equal(primaryKey(["claude", "codex", "opencode"], undefined), "claude");
  assert.equal(primaryKey(["codex", "opencode"], "claude"), "codex", "a provider that is not installed is not primary");
  assert.equal(primaryKey([], "claude"), null);
});

test("orderedProviders puts the primary first and keeps S1 order for the rest", () => {
  const list = AGENTS.filter((a) => a.key !== "gemini").sort((a, b) => b.key.localeCompare(a.key));
  assert.deepEqual(orderedProviders(list, "opencode").map((p) => p.key), ["opencode", "claude", "codex"]);
  assert.deepEqual(orderedProviders(list, "shell").map((p) => p.key), ["claude", "codex", "opencode"]);
});

test("reading: main percent is the 5 h window, else the first; opencode gives its cost; no data gives the dash", () => {
  const limits = (windows) => ({ state: "ok", data: { kind: "limits", windows, plan: null, at: null } });
  const w = (label, percent) => ({ label, percent, resetsAt: null });
  assert.deepEqual(reading("claude", limits([w("7 d", 30), w("5 h", 42)]), 0), { text: "42%", percent: 42, label: "5 h", high: false });
  assert.deepEqual(reading("codex", limits([w("7 d", 30), w("1 d", 10)]), 0), { text: "30%", percent: 30, label: "7 d", high: false });
  assert.deepEqual(reading("opencode", { state: "ok", data: { kind: "stats", cost: "$30.95", input: "1", output: "2" } }, 0), { text: "$30.95", percent: null, label: "7 d", high: false });
  for (const entry of [{ state: "loading" }, { state: "error", error: "timeout" }, undefined]) {
    assert.deepEqual(reading("claude", entry, 0), { text: NO_READING, percent: null, label: "", high: false });
  }
  assert.equal(NO_READING, "–");
});

test("reading: 90 % and over is high, 89 % is not", () => {
  const at = (p) => reading("claude", { state: "ok", data: { kind: "limits", windows: [{ label: "5 h", percent: p, resetsAt: null }] } }, 0);
  assert.equal(HIGH_PERCENT, 90);
  assert.equal(at(89.4).high, false);
  assert.equal(at(90).high, true);
  assert.equal(at(100).high, true);
});

test("reading: a Codex window already reset reads 0 %", () => {
  const entry = { state: "ok", data: { kind: "limits", windows: [{ label: "5 h", percent: 95, resetsAt: 1000 }] } };
  assert.equal(reading("codex", entry, 2000).text, "0%");
  assert.equal(reading("claude", entry, 2000).text, "95%");
});

// ---- rendering ----

test("AC-V3.1: the primary provider follows the focused pane: claude, codex, opencode", async () => {
  for (const key of ["claude", "codex", "opencode"]) {
    focusProgram(key);
    const { view } = await start();
    const primary = findById(control(view), "usage-primary");
    assert.ok(primary, `${key}: a primary part`);
    assert.deepEqual(svgPaths(primary), [`icons/${key}.svg`]);
    assert.deepEqual(svgPaths(control(view)), [`icons/${key}.svg`], "the pill shows one provider (Q6)");
  }
});

test("the primary is the first installed provider when the focused pane runs no provider, or nothing is focused", async () => {
  focusProgram("zsh");
  let { view } = await start();
  assert.deepEqual(svgPaths(findById(control(view), "usage-primary")), ["icons/claude.svg"]);
  hooks.focused = null;
  ({ view } = await start());
  assert.deepEqual(svgPaths(findById(control(view), "usage-primary")), ["icons/claude.svg"]);
  hooks.knownAgents = async () => AGENTS.filter((a) => a.key !== "claude");
  ({ view } = await start());
  assert.deepEqual(svgPaths(findById(control(view), "usage-primary")), ["icons/codex.svg"]);
});

test("the control: h 20, RADIUS.control, 11 px, never shrinks, and has no divider", async () => {
  const { view } = await start();
  const c = control(view);
  assert.equal(c.nodeId, "usage");
  assert.equal(call(c, "h"), 20);
  assert.equal(call(c, "rounded"), RADIUS.control);
  assert.equal(call(c, "text_size"), 11);
  assert.ok(c.calls.some(([n]) => n === "flex_none"));
  assert.equal(findById(c, "usage-divider"), null);
});

test("before the first hover the pill shows the primary's icon and the dash, no ring and no bar, and nothing is fetched", async () => {
  focusProgram("codex");
  const { view } = await start();
  await settle();
  assert.equal(calls.length, 0);
  const c = control(view);
  assert.deepEqual(svgPaths(c), ["icons/codex.svg"]);
  assert.deepEqual(textsOf(c), ["–"]);
  assert.equal(findById(c, "usage-bar"), null);
});

test("after a hover the pill is the ring and the percent only: no bar, no window label, no other provider", async () => {
  focusProgram("claude");
  const { view } = await start();
  await hover(view);
  const c = control(view);
  const primary = findById(c, "usage-primary");
  assert.deepEqual(textsOf(primary), ["42%"]);
  assert.deepEqual(svgPaths(primary), ["mods/herdsidian-status/ring/ring-040.svg"]);
  assert.equal(lastCall(findById(primary, "usage-percent"), "text_color"), T.foreground);
  for (const id of ["usage-bar", "usage-fill", "usage-label", "usage-other-codex", "usage-other-opencode", "usage-other-claude"]) {
    assert.equal(findById(c, id), null, id);
  }
  assert.deepEqual(textsOf(c), ["42%"]);
});

test("an opencode primary shows its 7-day cost after its icon, without a ring, a bar or a label", async () => {
  focusProgram("opencode");
  const { view } = await start();
  await hover(view);
  const primary = findById(control(view), "usage-primary");
  assert.deepEqual(textsOf(primary), ["$30.95"]);
  assert.deepEqual(svgPaths(primary), ["icons/opencode.svg"]);
  assert.equal(findById(primary, "usage-bar"), null);
  assert.equal(findById(primary, "usage-label"), null);
});

test("at 90 % and over the ring and the percent use the blocked color pushed for the sidebar", async () => {
  assert.equal(typeof tokensMod.statusColor, "function", "statusColor is in tokens.js");
  const blocked = tokensMod.statusColor(globalThis.__herdsidianStubs.herdr.theme(), "blocked", "sidebar").color;
  claudePercent = 93;
  focusProgram("claude");
  const { view } = await start();
  await hover(view);
  const primary = findById(control(view), "usage-primary");
  assert.equal(lastCall(findById(primary, "usage-percent"), "text_color"), blocked);
  const ring = walk(primary).find((n) => n.kind === "svg");
  assert.equal(ring.arg, "mods/herdsidian-status/ring/ring-095.svg");
  assert.equal(lastCall(ring, "text_color"), blocked);
  assert.equal(findById(primary, "usage-fill"), null);
});

test("below 90 % there is no alert mark", async () => {
  claudePercent = 89;
  focusProgram("claude");
  const { view } = await start();
  await hover(view);
  assert.ok(!textsOf(control(view)).includes("!"));
});

test("AC-V3.2: the hover card has the timing, opens above the footer from its left corner and lists every installed provider, primary first, tagged focused pane", async () => {
  focusProgram("codex");
  const { view } = await start();
  await hover(view);
  const hc = hovercard(view);
  assert.equal(call(hc, "open_delay"), 0);
  assert.equal(call(hc, "close_delay"), 150);
  assert.equal(call(hc, "anchor"), "bottom_left");
  const content = call(hc, "content");
  const text = textsOf(content).join(" | ");
  assert.ok(text.indexOf("Codex") < text.indexOf("Claude Code") && text.indexOf("Claude Code") < text.indexOf("opencode"), text);
  assert.doesNotMatch(text, /Gemini/);
  assert.equal(text.split("focused pane").length - 1, 1);
  assert.ok(text.indexOf("Codex") < text.indexOf("focused pane") && text.indexOf("focused pane") < text.indexOf("Claude Code"));
  assert.match(text, /5 h \| 42%/);
  assert.match(text, /Last 7 days, no usage limits/);
  const tag = walk(content).find((n) => n.kids.includes("focused pane"));
  assert.equal(call(tag, "h"), 16);
  assert.equal(call(tag, "rounded"), RADIUS.control);
  assert.equal(lastCall(tag, "bg"), k.accentSoft);
  assert.equal(call(tag, "text_size"), 10);
});

test("with no focused provider the card lists the first provider first but has no focused pane tag", async () => {
  for (const setup of [() => { hooks.focused = null; }, () => focusProgram("zsh")]) {
    setup();
    const { view } = await start();
    await hover(view);
    const text = textsOf(call(hovercard(view), "content")).join(" | ");
    assert.ok(text.indexOf("Claude Code") >= 0 && text.indexOf("Claude Code") < text.indexOf("Codex"));
    assert.doesNotMatch(text, /focused pane/);
  }
});

test("V8: the Usage hover card is an overlay: RADIUS.overlay", async () => {
  const { view } = await start();
  assert.equal(call(call(hovercard(view), "content"), "rounded"), RADIUS.overlay);
});

test("the fetch rules hold: one fetch per provider on the first hover, none inside 5 minutes, none on leaving", async () => {
  const { view } = await start();
  hoverHandler(hovercard(view))(false);
  await settle();
  assert.equal(calls.length, 0);
  await hover(view);
  assert.deepEqual(calls.map(([c]) => c), ["/bin/sh", "/bin/sh", "opencode"]);
  await hover(view);
  assert.equal(calls.length, 3);
});

test("a click on the control also loads the readings", async () => {
  const { view } = await start();
  const c = control(view);
  assert.equal(typeof c.onClick, "function");
  c.onClick();
  await settle();
  assert.equal(calls.length, 3);
});

test("AC-V3.3: usageInStatus off removes the control and no fetch can start", async () => {
  state.shared["herdsidian.settings"] = { usageInStatus: false };
  const { view } = await start();
  const tree = view.render();
  assert.equal(findById(tree, "usage"), null);
  assert.equal(walk(tree).find((n) => n.kind === "hovercard"), undefined);
  await view.hoverUsage(true);
  await settle();
  assert.equal(calls.length, 0);
});

test("the status bar no longer shows the theme name", async () => {
  const { view } = await start();
  const tree = view.render();
  assert.equal(findById(tree, "theme-name"), null);
  assert.ok(!textsOf(tree).includes("hs_nord_theme"));
});

// B4: the Needs you pill and its ⌘J key cap moved to the Agents header (guide-agents); the footer
// draws neither, whatever the Key hints setting or a bound chord.
test("B4: the footer draws no Needs you pill and no key cap with blocked agents, for every Key hints value", async () => {
  hooks.agents = [{ pane: "p1", status: "blocked" }, { pane: "p2", status: "blocked" }];
  state.shared.layout = "herdsidian";
  hooks.keys = [{ section: "layout:herdsidian", action: "guide-agents.next-blocked", keys: "cmd-alt-j" }];
  for (const mode of ["always", "modifier", "off"]) {
    state.shared["herdsidian.settings"] = { keyHints: mode };
    const { view } = await start();
    const tree = view.render();
    assert.equal(findById(tree, "status-needs"), null, `${mode}: no pill`);
    const texts = textsOf(tree);
    for (const text of ["Needs you", "Needs you · 2", "⌘J", "⌥⌘J"]) assert.ok(!texts.includes(text), `${mode}: ${text}`);
  }
});

test("turning usageInStatus on later loads the agents lazily, and nothing is fetched before a hover", async () => {
  state.shared["herdsidian.settings"] = { usageInStatus: false };
  focusProgram("codex");
  const { view } = await start();
  let asked = 0;
  hooks.knownAgents = async () => { asked++; return AGENTS; };
  view.render();
  await settle();
  assert.equal(asked, 0, "off: no agents asked");
  state.shared["herdsidian.settings"] = { usageInStatus: true };
  view.render();
  view.render();
  await settle();
  assert.equal(asked, 1, "on: asked once");
  assert.deepEqual(svgPaths(control(view)), ["icons/codex.svg"]);
  assert.equal(calls.length, 0, "no security/curl/opencode before the first hover");
});

test("no pill and no key cap without a blocked agent", async () => {
  hooks.agents = [{ pane: "p1", status: "working" }];
  const { view } = await start();
  assert.equal(findById(view.render(), "status-needs"), null);
  assert.ok(!textsOf(view.render()).includes("⌘J"));
});
