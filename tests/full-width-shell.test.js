// Full width, the shell around it (AC26, AC27): the layout file and the key, the toast in full width, the lint walk
// over `floating`, and the README. The layout tree itself is asserted in sidebar-width.test.js.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, fakeCx, findById } from "./support/mod-stubs.js";

const repo = new URL("..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(repo, rel), "utf8");

// What the host calls answer, set before main.js is imported: the stubs are read once, at import.
const host = globalThis.__herdsidianStubs.herdr;
let focus = null;
host.panes = () => [{ pane: "p1", app: "claude", program: { name: "Claude Code" }, branch: "feat/x", tab: "t1" }];
host.agents = () => [{ pane: "p1", status: "blocked", space_name: "herdsidian" }];
host.machines = () => [];
host.keys = () => [];
host.focused = () => focus;
host.window = () => ({ platform: "macos", titlebar: "none", active: true });
let opened = 0;
host.openOverlay = () => `win-${++opened}`;
host.closeOverlay = () => {};
globalThis.__herdsidianStubs["gpui-kit"].image = (path) => ({ image: path });

const { default: Toast } = await import("../mods/herdsidian-toast/main.js");
const { SIDEBAR_WIDTH } = await import("../lib/sidebar.js");

const KEY = "herdsidian-toast";
const rootWith = (workHidden) => ({ id: "root", type: "row", children: [
  { id: "sidebar", type: "column", hidden: workHidden, children: [] },
  { id: "work", type: "column", ...(workHidden ? { hidden: true } : {}), children: [] },
  { id: "herdsidian", type: "block", size: { px: 500 } },
] });

beforeEach(() => {
  state.props = {}; state.shared = {}; state.runs = []; state.viewport = null; state.layout = rootWith(false);
  focus = null; opened = 0;
});

function timedCx() {
  const cx = fakeCx();
  cx.timers = [];
  cx.stop_propagation = () => {};
  cx.timer = { after: (ms, fn) => { cx.timers.push({ ms, fn, kind: "after", done: false }); }, every: (ms, fn) => { cx.timers.push({ ms, fn, kind: "every", done: false }); } };
  cx.drain = () => {
    for (let i = 0; i < 20; i++) {
      const t = cx.timers.find((x) => !x.done && x.kind === "after");
      if (!t) return;
      t.done = true; t.fn(cx);
    }
  };
  cx.tick = () => cx.timers.filter((x) => x.kind === "every").forEach((t) => t.fn(cx));
  return cx;
}

const needsYou = () => ({ level: "warning", title: "Needs you", body: "", action: { name: "pane.focus", args: { pane: "p1" } } });
const cards = () => state.shared[KEY]?.cards ?? [];
function post() {
  state.props = { ...needsYou(), overlay: "host-1" };
  new Toast().init(state.props, timedCx());
}
function stackCopy() {
  state.props = { stack: true, overlay: state.shared[KEY].window.id };
  const cx = timedCx();
  const view = new Toast();
  view.init(state.props, cx);
  return { cx, tree: () => view.render(cx) };
}

// ---- the layout file and the key
test("S1 the herdsidian block has max SIDEBAR_WIDTH.max and window_drag", () => {
  const tree = JSON.parse(read("layouts/herdsidian.json"));
  const block = tree.children.find((n) => n.id === "herdsidian");
  assert.equal(block.max, SIDEBAR_WIDTH.max);
  assert.equal(block.window_drag, true);
});

test("S2 the root has exactly one floating entry, the router copy of the toolbar", () => {
  const tree = JSON.parse(read("layouts/herdsidian.json"));
  assert.deepEqual(tree.floating, [{ id: "herdsidian-router", content: { mod: "herdsidian-tabs", props: { router: true } }, edge: "top", align: "start" }]);
});

test("S3 the layout file text equals JSON.stringify(tree, null, 2) plus a newline", () => {
  const text = read("layouts/herdsidian.json");
  assert.equal(text, JSON.stringify(JSON.parse(text), null, 2) + "\n");
});

test("S4 keys.json binds cmd-shift-m to herdsidian.full in layout:herdsidian and not in mod:herdsidian", () => {
  const keys = JSON.parse(read("keys.json"));
  assert.equal(keys["layout:herdsidian"]["cmd-shift-m"], "herdsidian.full");
  assert.equal(keys["mod:herdsidian"]?.["cmd-shift-m"], undefined);
});

// ---- the toast
test("S5 work hidden, Herdr active: a needs-you notice of the focused pane gives a card", () => {
  focus = { pane: "p1" };
  state.layout = rootWith(true);
  post();
  assert.equal(cards().length, 1);
});

test("S6 work shown, Herdr active: a needs-you notice of the focused pane gives no card (today's result)", () => {
  focus = { pane: "p1" };
  post();
  assert.equal(cards().length, 0);
});

test("S7 work hidden: a shown needs-you card of the focused pane stays", () => {
  state.layout = rootWith(true);
  post();
  assert.equal(cards().length, 1);
  const { cx, tree } = stackCopy();
  tree();
  focus = { pane: "p1" };
  cx.tick();
  tree();
  cx.drain();
  assert.equal(cards().length, 1);
});

test("S8 work shown: a needs-you card of the pane the person now looks at leaves (today's result)", () => {
  post();
  assert.equal(cards().length, 1);
  const { cx, tree } = stackCopy();
  tree();
  focus = { pane: "p1" };
  cx.tick();
  tree();
  cx.drain();
  assert.equal(cards().length, 0);
});

test("S9 Go to agent with work hidden runs herdsidian.full-off before its focus command", () => {
  state.layout = rootWith(true);
  post();
  const { cx, tree } = stackCopy();
  const id = cards()[0].id;
  findById(tree(), `toast-go-${id}`).onClick({}, cx);
  assert.deepEqual(state.runs, [["herdsidian.full-off", {}], ["pane.focus", { pane: "p1" }]]);
});

test("S10 Go to agent with work shown runs only its focus command", () => {
  post();
  const { cx, tree } = stackCopy();
  const id = cards()[0].id;
  findById(tree(), `toast-go-${id}`).onClick({}, cx);
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p1" }]]);
});

// ---- lint walks `floating`
const dirs = [];
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

function lintCopy(edit) {
  const dir = mkdtempSync(join(tmpdir(), "herdsidian-lint-full-"));
  dirs.push(dir);
  cpSync(repo, dir, { recursive: true, filter: (src) => !/(^|\/)(\.git|node_modules)$/.test(src) });
  if (edit) edit(dir);
  const r = spawnSync(process.execPath, ["scripts/lint.js"], { cwd: dir, encoding: "utf8" });
  return { code: r.status, stderr: r.stderr };
}

test("S11 lint fails when a floating entry names a mod that does not exist", () => {
  const r = lintCopy((dir) => {
    const file = join(dir, "layouts/herdsidian.json");
    const tree = JSON.parse(readFileSync(file, "utf8"));
    tree.floating = [...(tree.floating ?? []), { id: "ghost", content: { mod: "no-such-mod" }, edge: "top", align: "start" }];
    writeFileSync(file, JSON.stringify(tree, null, 2) + "\n");
  });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /no-such-mod/);
});

test("S11b lint reports a floating that is not an array with a clear message, not a crash", () => {
  const r = lintCopy((dir) => {
    const file = join(dir, "layouts/herdsidian.json");
    const tree = JSON.parse(readFileSync(file, "utf8"));
    tree.floating = { id: "ghost", content: { mod: "herdsidian-tabs" } };
    writeFileSync(file, JSON.stringify(tree, null, 2) + "\n");
  });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /layouts\/herdsidian\.json: .*floating must be an array/);
  assert.doesNotMatch(r.stderr, /TypeError/);
});

test("S12 lint passes on the clean copy", () => {
  const r = lintCopy();
  assert.equal(r.code, 0, r.stderr);
});

// ---- docs
test("S13 the README names the key and the feature", () => {
  const text = read("README.md");
  assert.ok(text.includes("⇧⌘M"), "⇧⌘M");
  assert.ok(text.includes("Full width"), "Full width");
});
