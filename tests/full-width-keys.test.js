// The router copy of herdsidian-tabs (ADR-0014): exactly one copy routes the tab keys, the router copy leaves full
// width before a hide, hosts the settle rule and the gutter while `work` is hidden, and runs the start gate with the
// toolbar copy. Covers AC24 (keys), AC25 (tab key, settle) and AC23 (settle). Trees are read after `apply`.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  state, settle, fullLayout, apply, setViewport, mountRouter, mountToolbar, mountSidebar, FULL, STORE, HIDDEN, RELEASE,
} from "./support/full-width-kit.js";
import { themeOf } from "./support/themes.js";

const { HERDSIDIAN_VERSION } = await import("../lib/release.js");
// Loaded in each test, so a missing export fails that test, not the whole file.
const lib = () => import("../lib/sidebar.js");

const BLOCK = "herdsidian";
const hide = (id) => ["layout.hide", { id }];
const show = (id) => ["layout.show", { id }];
const px = (n) => ["layout.resize", { id: BLOCK, px: n }];
const WEIGHT = ["layout.resize", { id: BLOCK, weight: 1 }];

function deepFreeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

// Full width from 500 px with both columns shown, and its record.
const START = deepFreeze(fullLayout());
const FULL_TREE = deepFreeze(apply(START, [hide("sidebar"), hide("work"), WEIGHT]));
const RECORD = deepFreeze({ width: 500, left: true, work: true });
// Full width from 1000 px with the left sidebar hidden before.
const LEFT_OFF_TREE = deepFreeze(apply(fullLayout({ width: 1000, left: false }), [hide("work"), WEIGHT]));
const LEFT_OFF = deepFreeze({ width: 1000, left: false, work: true });

const SEEN = deepFreeze({ welcomed: true, lastSeen: HERDSIDIAN_VERSION });
const WELCOME_OVERLAY = deepFreeze({ mod: "herdsidian", kind: "window", key: "herdsidian-release", width: 560, height: 620, props: { release: { page: "welcome" } } });

// Every setShared call, in order. The values the test stored stay the same objects (a shallow copy of the map).
let writes = [];
function useStore(initial) {
  writes = [];
  state.shared = new Proxy({ ...initial }, { set(target, key, value) { writes.push([key, value]); target[key] = value; return true; } });
}
// The stores of a person who has seen this version, on the Notes tab, plus `extra`.
const stores = (extra = {}) => ({ [RELEASE]: SEEN, [STORE]: { tab: "notes" }, ...extra });
const recordCleared = () => assert.equal(state.shared[FULL] ?? null, null, "the record is cleared");

// Nothing written and every stored value still the very object that was stored.
function untouched(initial, where) {
  assert.deepEqual(writes, [], where);
  assert.deepEqual(Object.keys(state.shared).sort(), Object.keys(initial).sort(), where);
  for (const key of Object.keys(initial)) assert.equal(state.shared[key], initial[key], `${where}: ${key}`);
}

const diskWrite = state.writeTextFile, diskRead = state.readTextFile;
beforeEach(() => {
  setViewport(null);
  state.writeTextFile = diskWrite; state.readTextFile = diskRead;
  state.files = {};
});

// ---- Exactly one route (R5): toolbar or router copy x work shown or hidden ----

// Work shown: the sidebar hidden, so `files` shows it (a run and a write). Work hidden: full width, `files` switches tab.
const CASES = {
  shown: { layout: deepFreeze(fullLayout({ hidden: true })), extra: {}, runs: [show(BLOCK)] },
  hidden: { layout: FULL_TREE, extra: { [FULL]: RECORD }, runs: [] },
};
const COPIES = { toolbar: mountToolbar, router: mountRouter };

for (const work of ["shown", "hidden"]) {
  for (const copy of ["toolbar", "router"]) {
    const routes = (copy === "toolbar") === (work === "shown");
    const other = copy === "toolbar" ? "router" : "toolbar";
    test(`R5: with work ${work} the ${copy} copy ${routes ? "routes" : "does not route"} herdsidian-tabs.files`, async () => {
      const { layout, extra, runs } = CASES[work];
      if (!routes) {
        // Control: the other copy in the same state routes, so the recording sees a route.
        useStore(stores(extra));
        await COPIES[other]({ layout, commands: ["files"] });
        assert.deepEqual(state.runs, runs, `control: ${other}`);
        assert.deepEqual(writes, [[STORE, { tab: "files" }]], `control: ${other}`);
      }
      const initial = stores(extra);
      useStore(initial);
      await COPIES[copy]({ layout, commands: ["files"] });
      if (routes) {
        assert.deepEqual(state.runs, runs);
        assert.deepEqual(writes, [[STORE, { tab: "files" }]]);
      } else {
        assert.deepEqual(state.runs, []);
        untouched(initial, `${copy} with work ${work}`);
      }
    });
  }
}

// Both copies get the same command: the runs and writes equal those of the one copy that routes.
const BOTH = {
  shown: { layout: CASES.shown.layout, extra: {}, command: "files", alone: mountToolbar },
  hidden: { layout: FULL_TREE, extra: { [FULL]: RECORD }, command: "notes", alone: mountRouter },
};
for (const work of ["shown", "hidden"]) {
  for (const order of [["toolbar", "router"], ["router", "toolbar"]]) {
    test(`R5: with work ${work}, both copies given the same key (${order.join(" then ")}) route it once`, async () => {
      const { layout, extra, command, alone } = BOTH[work];
      useStore(stores(extra));
      await alone({ layout, commands: [command] });
      const oneRuns = state.runs, oneWrites = writes;
      assert.ok(oneRuns.length > 0, "the one route runs a command");

      useStore(stores(extra));
      const runs = [];
      for (const copy of order) {
        await COPIES[copy]({ layout, commands: [command] });
        runs.push(...state.runs);
      }
      assert.deepEqual(runs, oneRuns);
      assert.deepEqual(writes, oneWrites);
    });
  }
}

test("R5: with no work node the toolbar copy routes as today and the router copy does not", async () => {
  const layout = deepFreeze({ id: "root", children: [{ id: BLOCK, size: { px: 380 }, hidden: true }] });
  useStore(stores());
  await mountToolbar({ layout, commands: ["files"] });
  assert.deepEqual(state.runs, [show(BLOCK)]);
  assert.deepEqual(writes, [[STORE, { tab: "files" }]]);

  const initial = stores();
  useStore(initial);
  await mountRouter({ layout, commands: ["files"] });
  assert.deepEqual(state.runs, []);
  untouched(initial, "router copy, no work node");
});

// ---- Full width through the router copy (AC24 keys, AC25 tab key) ----

test("AC24: in full width another tab's key writes { tab } and runs nothing", async () => {
  useStore(stores({ [FULL]: RECORD }));
  await mountRouter({ layout: FULL_TREE, commands: ["files"] });
  assert.deepEqual(state.runs, []);
  assert.deepEqual(writes, [[STORE, { tab: "files" }]]);
  assert.equal(state.shared[FULL], RECORD, "full width stays on: the record is kept");
});

test("AC24, PR 1 AC9: in full width a hidden tab's key does nothing", async () => {
  // Control: a shown tab's key in the same state writes.
  useStore(stores({ [FULL]: RECORD, [HIDDEN]: ["changes"] }));
  await mountRouter({ layout: FULL_TREE, commands: ["files"] });
  assert.deepEqual(writes, [[STORE, { tab: "files" }]], "control");

  const initial = stores({ [FULL]: RECORD, [HIDDEN]: ["changes"] });
  useStore(initial);
  await mountRouter({ layout: FULL_TREE, commands: ["changes"] });
  assert.deepEqual(state.runs, []);
  untouched(initial, "hidden tab key");
});

test("AC25: in full width the drawn tab's key runs the fullOff commands, then hides the sidebar, and clears the record", async () => {
  useStore(stores({ [FULL]: RECORD }));
  await mountRouter({ layout: FULL_TREE, commands: ["notes"] });
  assert.deepEqual(state.runs, [px(500), show("work"), show("sidebar"), hide(BLOCK)]);
  recordCleared();
  const after = apply(FULL_TREE, state.runs);
  assert.deepEqual(after, fullLayout({ hidden: true }), "work and the left sidebar are shown, the sidebar hidden at 500");
});

test("AC25: from full width at 1000 px with the left sidebar hidden before, the drawn tab's key keeps the left sidebar hidden", async () => {
  useStore(stores({ [FULL]: LEFT_OFF }));
  await mountRouter({ layout: LEFT_OFF_TREE, commands: ["notes"] });
  assert.deepEqual(state.runs, [px(1000), show("work"), hide(BLOCK)]);
  recordCleared();
  assert.deepEqual(apply(LEFT_OFF_TREE, state.runs), fullLayout({ width: 1000, left: false, hidden: true }));
});

// ---- The router render ----

for (const [name, layout, extra] of [["work hidden", FULL_TREE, { [FULL]: RECORD }], ["work shown", START, {}]]) {
  test(`the router copy's render is an empty div (${name})`, async () => {
    useStore(stores(extra));
    const m = await mountRouter({ layout });
    const node = m.tree();
    assert.equal(node.kind, "div");
    assert.equal(node.kids.length, 0, "no child");
    assert.equal(node.nodeId, null, "no id of the toolbar");
    assert.deepEqual(node.calls.map(([name]) => name), [], "a bare div()");
  });
}

// ---- The settle rule (AC23, AC25), hosted by the router copy ----

// Renders the router copy three times on one tree: the settle runs `expected` once and the tree ends as `final`.
async function settleOnce({ tree, record, expected, final }) {
  useStore(stores(record === undefined ? {} : { [FULL]: record }));
  const m = await mountRouter({ layout: tree });
  m.tree();
  await settle();
  assert.deepEqual(state.runs, expected);
  m.tree(); m.tree();
  await settle();
  assert.deepEqual(state.runs, expected, "a second and third render run nothing more");
  recordCleared();
  assert.deepEqual(apply(tree, state.runs), final);
}

test("settle, sidebar hidden in full width (H, not P, record): the fullOff commands, once", async () => {
  await settleOnce({ tree: deepFreeze(apply(FULL_TREE, [hide(BLOCK)])), record: RECORD,
    expected: [px(500), show("work"), show("sidebar")], final: fullLayout({ hidden: true }) });
});

test("settle, sidebar hidden in full width with no record: 380 px with both columns, once", async () => {
  await settleOnce({ tree: deepFreeze(apply(FULL_TREE, [hide(BLOCK)])), record: undefined,
    expected: [px(380), show("work"), show("sidebar")], final: fullLayout({ width: 380, hidden: true }) });
});

test("settle, sidebar hidden in full width from 1000 px with the left sidebar hidden before: no show of the left sidebar", async () => {
  await settleOnce({ tree: deepFreeze(apply(LEFT_OFF_TREE, [hide(BLOCK)])), record: LEFT_OFF,
    expected: [px(1000), show("work")], final: fullLayout({ width: 1000, left: false, hidden: true }) });
});

test("settle, hidden and sized in px with a record (H, P, R): shows work and the left sidebar, no resize", async () => {
  await settleOnce({ tree: deepFreeze(apply(FULL_TREE, [px(700), hide(BLOCK)])), record: RECORD,
    expected: [show("work"), show("sidebar")], final: fullLayout({ width: 700, hidden: true }) });
});

test("settle, an edge drag ended full width (P, R, shown): the dragged px stays, work and the left sidebar come back", async () => {
  await settleOnce({ tree: deepFreeze(apply(FULL_TREE, [px(700)])), record: RECORD,
    expected: [show("work"), show("sidebar")], final: fullLayout({ width: 700 }) });
});

test("settle: work hidden by the person (no record, px size) runs nothing, shown or hidden block", async () => {
  // Control: the hidden block, px size, with a record, settles.
  useStore(stores({ [FULL]: RECORD }));
  const control = await mountRouter({ layout: deepFreeze(apply(FULL_TREE, [px(700), hide(BLOCK)])) });
  control.tree();
  await settle();
  assert.deepEqual(state.runs, [show("work"), show("sidebar")], "control");

  for (const tree of [fullLayout({ work: false }), fullLayout({ work: false, hidden: true })].map(deepFreeze)) {
    const initial = stores();
    useStore(initial);
    const m = await mountRouter({ layout: tree });
    m.tree(); m.tree();
    await settle();
    assert.deepEqual(state.runs, [], JSON.stringify(tree.children[2]));
    untouched(initial, "work hidden by the person");
  }
});

test("settle: full width on (not H, not P) runs nothing and keeps the record", async () => {
  // Control: the same record with the sidebar hidden settles.
  useStore(stores({ [FULL]: RECORD }));
  const control = await mountRouter({ layout: deepFreeze(apply(FULL_TREE, [hide(BLOCK)])) });
  control.tree();
  await settle();
  assert.equal(state.runs.length, 3, "control");

  const initial = stores({ [FULL]: RECORD });
  useStore(initial);
  const m = await mountRouter({ layout: FULL_TREE });
  m.tree(); m.tree();
  await settle();
  assert.deepEqual(state.runs, []);
  untouched(initial, "full width on");
});

test("settle: the toolbar copy never settles", async () => {
  // Control: the router copy settles the edge-drag row.
  useStore(stores({ [FULL]: RECORD }));
  const control = await mountRouter({ layout: deepFreeze(apply(FULL_TREE, [px(700)])) });
  control.tree();
  await settle();
  assert.deepEqual(state.runs, [show("work"), show("sidebar")], "control");

  for (const tree of [apply(FULL_TREE, [hide(BLOCK)]), apply(FULL_TREE, [px(700), hide(BLOCK)])].map(deepFreeze)) {
    const initial = stores({ [FULL]: RECORD });
    useStore(initial);
    const m = await mountToolbar({ layout: tree });
    m.tree(); m.tree();
    await settle();
    assert.deepEqual(state.runs, [], JSON.stringify(tree.children[2]));
    untouched(initial, "toolbar copy");
  }
});

// (rev 2) Settle with a viewport. Left sidebar hidden before full width, so the limit has no left part.
// font 14 (settings has no font_size), cell width 1, zoom 1, divider 1.
async function releasedWidth(viewport) {
  const { SNAP, SIDEBAR_WIDTH } = await lib();
  const workMin = Math.max(SNAP.floor, Math.ceil(SNAP.cols * SNAP.font * SNAP.cell) + SNAP.chrome);
  const limit = viewport - 1 - workMin;
  return { limit, width: Math.max(SIDEBAR_WIDTH.narrow, limit - SNAP.back) };
}
const RIGHT_ONLY = deepFreeze(apply(fullLayout({ left: false }), [hide("work"), WEIGHT]));
const RIGHT_ONLY_RECORD = deepFreeze({ width: 500, left: false, work: true });

test("rev 2 settle: an edge drag to a px above limit - back (1920 window) is first resized to the released width", async () => {
  setViewport(1920);
  const { width } = await releasedWidth(1920);
  assert.ok(1500 > width, "the fixture is above the released width");
  await settleOnce({ tree: deepFreeze(apply(RIGHT_ONLY, [px(1500)])), record: RIGHT_ONLY_RECORD,
    expected: [px(width), show("work")], final: fullLayout({ width, left: false }) });
});

test("rev 2 settle: a hidden block sized above limit - back is first resized to the released width", async () => {
  setViewport(1920);
  const { width } = await releasedWidth(1920);
  await settleOnce({ tree: deepFreeze(apply(RIGHT_ONLY, [px(1500), hide(BLOCK)])), record: RIGHT_ONLY_RECORD,
    expected: [px(width), show("work")], final: fullLayout({ width, left: false, hidden: true }) });
});

test("rev 2 settle: a px under limit - back (1000 in a 1920 window) is kept", async () => {
  setViewport(1920);
  const { width } = await releasedWidth(1920);
  assert.ok(1000 < width, "the fixture is under the released width");
  await settleOnce({ tree: deepFreeze(apply(RIGHT_ONLY, [px(1000)])), record: RIGHT_ONLY_RECORD,
    expected: [show("work")], final: fullLayout({ width: 1000, left: false }) });
});

// ---- The glass gutter: the router copy while work is hidden, the toolbar copy otherwise ----

const LAYOUT_PATH = "/herdr-home/layouts/herdsidian.json";
const shipped = readFileSync(new URL("../layouts/herdsidian.json", import.meta.url), "utf8");
const { herdr } = globalThis.__herdsidianStubs;
let fileWrites = [];

// Glass on, the layout name stored and the shipped file on the fake disk; every file write is recorded.
async function withGlass(fn) {
  const keep = herdr.theme;
  herdr.theme = () => themeOf("carbon", { glass: true });
  try { await fn(); } finally { herdr.theme = keep; }
}
function glassDisk() {
  state.files = { [LAYOUT_PATH]: shipped };
  fileWrites = [];
  state.writeTextFile = async (...args) => { await diskWrite(...args); fileWrites.push(args); };
}
const GUTTER = {
  hidden: { layout: FULL_TREE, extra: { [FULL]: RECORD, layout: "herdsidian" } },
  shown: { layout: START, extra: { layout: "herdsidian" } },
};

async function gutterWrites(mount, work) {
  glassDisk();
  useStore(stores(GUTTER[work].extra));
  const m = await mount({ layout: GUTTER[work].layout });
  m.tree();
  await settle();
  return fileWrites.map(([path]) => path);
}

test("gutter: with work hidden and the glass on the router copy writes the gutter after the settle time", async () => {
  await withGlass(async () => {
    assert.deepEqual(await gutterWrites(mountRouter, "hidden"), [LAYOUT_PATH]);
    assert.notEqual(state.files[LAYOUT_PATH], shipped);
  });
});

test("gutter: with work hidden the toolbar copy writes no gutter", async () => {
  await withGlass(async () => {
    assert.deepEqual(await gutterWrites(mountToolbar, "hidden"), []);
    assert.equal(state.files[LAYOUT_PATH], shipped);
    // Control, after: the router copy in the same state writes it.
    assert.deepEqual(await gutterWrites(mountRouter, "hidden"), [LAYOUT_PATH], "control");
  });
});

test("gutter: with work shown and the glass on the toolbar copy writes the gutter", async () => {
  await withGlass(async () => {
    assert.deepEqual(await gutterWrites(mountToolbar, "shown"), [LAYOUT_PATH]);
  });
});

test("gutter: with work shown the router copy writes no gutter", async () => {
  await withGlass(async () => {
    assert.deepEqual(await gutterWrites(mountRouter, "shown"), []);
    assert.equal(state.files[LAYOUT_PATH], shipped);
    // Control, after: the toolbar copy in the same state writes it.
    assert.deepEqual(await gutterWrites(mountToolbar, "shown"), [LAYOUT_PATH], "control");
  });
});

// ---- The start gate with two copies (the gate itself is covered by release-gate.test.js) ----

for (const [work, layout] of [["shown", START], ["hidden", FULL_TREE]]) {
  for (const order of [["toolbar", "router"], ["router", "toolbar"]]) {
    test(`gate: empty stores, work ${work}, both copies render (${order.join(" then ")}): exactly one welcome`, async () => {
      const mounts = {};
      mounts.toolbar = await mountToolbar({ layout, shared: {} });
      mounts.router = await mountRouter({ layout });
      for (const copy of order) mounts[copy].tree();
      await settle();
      for (const copy of order) mounts[copy].tree();
      await settle();
      assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
      assert.deepEqual(state.shared[RELEASE], { welcomed: true, lastSeen: HERDSIDIAN_VERSION });
    });
  }
}

test("gate: a start in full width with only the router copy opens the welcome once and stores the record", async () => {
  const m = await mountRouter({ layout: FULL_TREE, shared: {} });
  m.tree();
  await settle();
  m.tree(); m.tree();
  await settle();
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
  assert.deepEqual(state.shared[RELEASE], { welcomed: true, lastSeen: HERDSIDIAN_VERSION });
});

// ---- Interleavings ----

// A cx whose sleeps wait until the test lets them go.
function holdSleeps(cx) {
  const waits = [];
  cx.sleep = () => new Promise((resolve) => waits.push(resolve));
  return async () => {
    for (let round = 0; round < 5 && waits.length; round++) {
      while (waits.length) waits.shift()();
      await settle();
    }
  };
}

test("interleaving: a settle queued, then full width on again before it runs: it reads again and runs nothing", async () => {
  // Control: a queued settle of the hidden-sidebar row runs when let go.
  useStore(stores({ [FULL]: RECORD }));
  const control = await mountRouter({ layout: deepFreeze(apply(FULL_TREE, [hide(BLOCK)])) });
  const goControl = holdSleeps(control.cx);
  control.tree();
  await settle();
  await goControl();
  assert.deepEqual(state.runs, [px(500), show("work"), show("sidebar")], "control");

  // An edge drag ended full width; the settle is queued; full width comes back before it runs.
  const initial = stores({ [FULL]: RECORD });
  useStore(initial);
  const m = await mountRouter({ layout: deepFreeze(apply(FULL_TREE, [px(700)])) });
  const go = holdSleeps(m.cx);
  m.tree();
  await settle();
  assert.deepEqual(state.runs, [], "nothing runs inside render");
  state.layout = FULL_TREE;
  await go();
  m.tree();
  await go();
  assert.deepEqual(state.runs, []);
  untouched(initial, "full width on again");
});

// The sidebar hidden in full width (A), and the same with another weight (B): two different settles of one row.
// The fake host refuses every command (state.layout is never applied), so each settle's condition stays on screen.
const REFUSED_A = deepFreeze(apply(FULL_TREE, [hide(BLOCK)]));
const REFUSED_B = deepFreeze(apply(REFUSED_A, [["layout.resize", { id: BLOCK, weight: 2 }]]));
const A_RUNS = [px(500), show("work"), show("sidebar")];
const B_RUNS = [px(380), show("work"), show("sidebar")];

test("no repeat: a render of a settle that already ran queues nothing, so a later tree is acted on only at its own render", async () => {
  useStore(stores({ [FULL]: RECORD }));
  const m = await mountRouter({ layout: REFUSED_A });
  const go = holdSleeps(m.cx);
  m.tree();
  await settle();
  await go();
  assert.deepEqual(state.runs, A_RUNS, "the first settle runs");
  // The commands were refused: the same tree renders again, then the tree changes before any task could run.
  m.tree();
  await settle();
  state.layout = REFUSED_B;
  await go();
  assert.deepEqual(state.runs, A_RUNS, "the render of the settle that ran queued nothing");
  m.tree();
  await settle();
  await go();
  assert.deepEqual(state.runs, [...A_RUNS, ...B_RUNS], "the new settle runs at its own render, once");
});

test("no repeat: a settle queued for another tree that reads, when it runs, the settle that already ran runs nothing", async () => {
  useStore(stores({ [FULL]: RECORD }));
  const m = await mountRouter({ layout: REFUSED_A });
  const go = holdSleeps(m.cx);
  m.tree();
  await settle();
  await go();
  assert.deepEqual(state.runs, A_RUNS, "the first settle runs");
  // A render of B queues a settle; the tree is back to A (refused) before it runs.
  state.layout = REFUSED_B;
  m.tree();
  await settle();
  state.layout = REFUSED_A;
  await go();
  assert.deepEqual(state.runs, A_RUNS, "the same settle is not run twice in a row");
  // Control: a queued settle of B that still reads B runs.
  state.layout = REFUSED_B;
  m.tree();
  await settle();
  await go();
  assert.deepEqual(state.runs, [...A_RUNS, ...B_RUNS], "control: B runs once");
});

// The `full` command (sidebar copy) and a tab key (both tabs copies) in one turn: Herdr applies the runs after it.
async function oneTurn(first, key) {
  const runs = [];
  const sidebar = () => mountSidebar({ layout: START, commands: ["full"] });
  const tabs = async () => {
    const copies = {};
    for (const copy of ["toolbar", "router"]) { copies[copy] = await COPIES[copy]({ layout: START, commands: [key] }); runs.push(...state.runs); }
    return copies.router;
  };
  let router;
  if (first === "full") { await sidebar(); runs.push(...state.runs); router = await tabs(); }
  else { router = await tabs(); await sidebar(); runs.push(...state.runs); }
  return { runs, router };
}

// The next turn: the router copy renders on the applied tree; its settle runs are applied too.
async function nextTurn(router, tree) {
  state.layout = tree;
  const from = state.runs.length;
  router.tree();
  await settle();
  return apply(tree, state.runs.slice(from));
}

for (const first of ["full", "key"]) {
  test(`interleaving: the drawn tab's key and the full command in one turn (${first} first): one hide, then the window is not empty`, async () => {
    useStore(stores());
    const { runs, router } = await oneTurn(first, "notes");
    assert.equal(runs.filter(([name, args]) => name === "layout.hide" && args?.id === BLOCK).length, 1, "the key routes once");
    assert.deepEqual(state.shared[FULL], RECORD, "the full command stored the record");
    const mid = apply(START, runs);
    assert.deepEqual(mid, apply(FULL_TREE, [hide(BLOCK)]));
    const after = await nextTurn(router, mid);
    assert.deepEqual(after, fullLayout({ hidden: true }), "work and the left sidebar are back, the sidebar hidden at 500");
    recordCleared();
  });

  test(`interleaving: another tab's key and the full command in one turn (${first} first): full width on, on that tab`, async () => {
    useStore(stores());
    const { runs, router } = await oneTurn(first, "files");
    assert.deepEqual(state.shared[STORE], { tab: "files" });
    assert.deepEqual(state.shared[FULL], RECORD);
    const mid = apply(START, runs);
    assert.deepEqual(mid, FULL_TREE);
    const after = await nextTurn(router, mid);
    assert.deepEqual(after, FULL_TREE, "full width stays on: nothing settles");
    assert.deepEqual(state.shared[FULL], RECORD);
  });
}
