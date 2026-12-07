// ADR-0022, U1, U2, P3, P4: the real toolbar mod (herdsidian-tabs) migrates the active layout file once.
// Only the copy that routes does it (the toolbar while `work` is shown, the router while it is hidden, ADR-0014),
// only while the live layout() still has the `status` block, with the compare-and-swap write, never with
// layout.set and never under layouts/.state/. The gutter write waits for the migration.
// The mounted toolbar with a theme the test changes, a fake disk (null for a missing file) and a cx whose
// sleep ends at once.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./support/mod-stubs.js";
import { gutterColor } from "../lib/glass.js";
import { themeOf } from "./support/themes.js";

// The mod captures the stubs when the kit loads it, so theme() and appHome() read variables set first.
let current = themeOf("carbon");
globalThis.__herdsidianStubs.herdr.theme = () => current;
globalThis.__herdsidianStubs.herdr.appHome = () => "/app";
const { state, mountTabs, settle } = await import("./support/sidebar-kit.js");

const FIXTURE = readFileSync(new URL("./fixtures/layout-1.12.0.json", import.meta.url), "utf8");
const PATH = "/app/layouts/herdsidian.json";
const STATE_PATH = "/app/layouts/.state/herdsidian.json";
const STATE_TEXT = '{"nodes":{"sidebar":{"size":{"px":300}}},"theme":"hs_nord_light"}\n';
const SEARCH = { id: "sidebar-search", type: "block", content: { mod: "herdsidian-chrome", props: { search: true } }, size: { px: 38 } };

function find(node, id, parent = null) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return { node, parent };
  for (const child of node.children ?? []) {
    const hit = find(child, id, node);
    if (hit) return hit;
  }
  return null;
}
const node = (tree, id) => find(tree, id)?.node;

// The spec's field list (U1, P1), applied to a copy of a 1.12 tree.
function migrated(tree) {
  const next = structuredClone(tree);
  const status = find(next, "status");
  status.parent.children = status.parent.children.filter((c) => c.id !== "status");
  node(next, "brand").size = { px: 40 };
  node(next, "tabs").size = { px: 38 };
  const footer = node(next, "sidebar-footer");
  footer.size = { px: 44 };
  footer.content.mod = "herdsidian-status";
  node(next, "work-body").padding = [2, 4];
  if (Object.hasOwn(next, "traffic_lights")) next.traffic_lights = [16, 13];
  const brand = find(next, "brand");
  brand.parent.children.splice(brand.parent.children.indexOf(brand.node) + 1, 0, structuredClone(SEARCH));
  return next;
}
const MIGRATED = migrated(JSON.parse(FIXTURE));

// The live tree Herdr shows for the 1.12 file; `hidden` hides the work column (full width).
function live({ hidden = false } = {}) {
  const tree = JSON.parse(FIXTURE);
  if (hidden) node(tree, "work").hidden = true;
  return tree;
}

const diskWrite = state.writeTextFile;
let reads, writes;

// The live tree, the files and the disk hooks, then one copy of herdsidian-tabs (`router`: the floating router
// copy), then the layout name. mountTabs clears the stores and renders once with no layout name; the test
// renders the frames it needs.
function mount({ router = false, layout = live(), name = "herdsidian", files = { [PATH]: FIXTURE } } = {}) {
  state.props = router ? { router: true } : {};
  state.layout = layout;
  state.files = { ...files };
  reads = [];
  writes = [];
  state.readTextFile = async (path) => { reads.push(path); return path in state.files ? state.files[path] : null; };
  state.writeTextFile = async (path, text, expected) => { writes.push([path, text, expected]); return diskWrite(path, text, expected); };
  const m = mountTabs();
  state.runs = [];
  if (name !== null) state.shared.layout = name;
  m.cx.sleep = async () => {};
  return m;
}

// Renders `n` frames, letting the started tasks finish after each one.
async function frames({ view, cx }, n = 3) {
  for (let i = 0; i < n; i++) {
    view.render(cx);
    await settle();
  }
}

const layoutWrites = (path = PATH) => writes.filter(([p]) => p === path);
const layoutReads = (path = PATH) => reads.filter((p) => p === path);

beforeEach(() => {
  current = themeOf("carbon");
  state.files = {};
  state.props = {};
});

test("the toolbar copy, work shown: the 1.12 file is migrated with one write, checked against the text read", async () => {
  const m = mount();
  await frames(m, 4);
  assert.equal(layoutWrites().length, 1);
  assert.equal(layoutWrites()[0][2], FIXTURE, "compare-and-swap against the text read");
  assert.deepEqual(JSON.parse(state.files[PATH]), MIGRATED);
  assert.equal(layoutReads().length, 1, "after the write the same live tree reads nothing more");
  await frames(m, 4);
  assert.equal(layoutReads().length, 1, "more frames of the same live tree read nothing");
  assert.equal(layoutWrites().length, 1);
});

test("the router copy, work hidden: the 1.12 file is migrated with one write", async () => {
  const m = mount({ router: true, layout: live({ hidden: true }) });
  await frames(m, 4);
  assert.equal(layoutWrites().length, 1);
  assert.equal(layoutWrites()[0][2], FIXTURE);
  assert.deepEqual(JSON.parse(state.files[PATH]), MIGRATED);
});

test("the toolbar copy, work hidden: it does not read or write the layout file", async () => {
  const m = mount({ layout: live({ hidden: true }) });
  await frames(m, 4);
  assert.equal(writes.length, 0);
  assert.equal(layoutReads().length, 0);
  assert.equal(state.files[PATH], FIXTURE);
});

test("the router copy, work shown: it does not read or write the layout file", async () => {
  const m = mount({ router: true });
  await frames(m, 4);
  assert.equal(writes.length, 0);
  assert.equal(layoutReads().length, 0);
  assert.equal(state.files[PATH], FIXTURE);
});

test("an active clone: its own file is migrated, the shipped name is not touched", async () => {
  const clone = "/app/layouts/herdsidian-mine.json";
  const m = mount({ name: "herdsidian-mine", files: { [PATH]: FIXTURE, [clone]: FIXTURE } });
  await frames(m, 4);
  assert.deepEqual(writes.map(([p]) => p), [clone]);
  assert.deepEqual(JSON.parse(state.files[clone]), MIGRATED);
  assert.equal(state.files[PATH], FIXTURE);
});

test("the migration never runs layout.set", async () => {
  const a = mount();
  await frames(a, 4);
  assert.deepEqual(JSON.parse(state.files[PATH]), MIGRATED, "the toolbar migrated");
  assert.equal(state.runs.some(([name]) => name === "layout.set"), false);
  const b = mount({ router: true, layout: live({ hidden: true }) });
  await frames(b, 4);
  assert.deepEqual(JSON.parse(state.files[PATH]), MIGRATED, "the router migrated");
  assert.equal(state.runs.some(([name]) => name === "layout.set"), false);
});

test("no path under layouts/.state/ is read or written", async () => {
  const m = mount({ files: { [PATH]: FIXTURE, [STATE_PATH]: STATE_TEXT } });
  await frames(m, 4);
  assert.equal(layoutWrites().length, 1, "the migration ran");
  assert.equal(reads.some((p) => p.includes("/layouts/.state/")), false);
  assert.equal(writes.some(([p]) => p.includes("/layouts/.state/")), false);
  assert.equal(state.files[STATE_PATH], STATE_TEXT);
});

test("no status block in layout(): the layout file is not read (glass off)", async () => {
  const m = mount({ layout: structuredClone(MIGRATED) });
  await frames(m, 4);
  assert.equal(reads.length, 0);
  assert.equal(writes.length, 0);
  assert.equal(state.files[PATH], FIXTURE);
});

test("herdr-app check (layout() is {}): nothing is read or written", async () => {
  const m = mount({ layout: {} });
  await frames(m, 4);
  assert.equal(reads.length, 0);
  assert.equal(writes.length, 0);
});

test("no layout name: nothing is read or written", async () => {
  const m = mount({ name: null });
  await frames(m, 4);
  assert.equal(reads.length, 0);
  assert.equal(writes.length, 0);
  assert.equal(state.files[PATH], FIXTURE);
});

test("a file that is not the 1.12 shape is left alone, with no error", async () => {
  const tree = JSON.parse(FIXTURE);
  node(tree, "brand").content.mod = "workspace-chrome";
  const own = JSON.stringify(tree, null, 2) + "\n";
  const m = mount({ files: { [PATH]: own } });
  await assert.doesNotReject(frames(m, 4));
  assert.equal(layoutReads().length, 1, "read once for the live tree");
  assert.equal(writes.length, 0);
  assert.equal(state.files[PATH], own);
});

test("a missing layout file: nothing is written and nothing throws", async () => {
  const m = mount({ files: {} });
  await assert.doesNotReject(frames(m, 4));
  assert.equal(layoutReads().length, 1, "read once for the live tree");
  assert.equal(writes.length, 0);
  assert.deepEqual(state.files, {});
});

test("a read that rejects: one read, nothing written, nothing thrown", async () => {
  const m = mount();
  state.readTextFile = async (path) => { reads.push(path); throw new Error(`EACCES ${path}`); };
  await assert.doesNotReject(frames(m, 4));
  assert.equal(layoutReads().length, 1);
  assert.equal(writes.length, 0);
  assert.equal(state.files[PATH], FIXTURE);
});

test("a lost swap is tried again on a later frame, and the file ends migrated", async () => {
  const m = mount();
  let lost = 0;
  state.writeTextFile = async (path, text, expected) => {
    writes.push([path, text, expected]);
    if (lost === 0) { lost += 1; throw new Error(`stale snapshot ${path}`); }
    return diskWrite(path, text, expected);
  };
  await frames(m, 8);
  assert.equal(lost, 1);
  assert.equal(layoutWrites().length, 2);
  assert.deepEqual(JSON.parse(state.files[PATH]), MIGRATED);
});

test("a swap that is always lost is tried again at most 3 times for the same live tree", async () => {
  const m = mount();
  state.writeTextFile = async (path, text, expected) => {
    writes.push([path, text, expected]);
    throw new Error(`stale snapshot ${path}`);
  };
  await frames(m, 12);
  assert.equal(layoutWrites().length, 4, "the first write and 3 retries");
  assert.equal(state.files[PATH], FIXTURE);
  await frames(m, 4);
  assert.equal(layoutWrites().length, 4, "the same live tree: no more tries");
  // A new live tree (the person dragged the sidebar) gets a new budget; this time the write lands.
  const moved = live();
  node(moved, "sidebar").size = { px: 300 };
  state.layout = moved;
  state.writeTextFile = async (path, text, expected) => { writes.push([path, text, expected]); return diskWrite(path, text, expected); };
  await frames(m, 4);
  assert.equal(layoutWrites().length, 5, "exactly one more try for the new live tree");
  assert.deepEqual(JSON.parse(state.files[PATH]), MIGRATED);
  await frames(m, 4);
  assert.equal(layoutWrites().length, 5, "the same live tree again: no more tries");
});

test("glass on: the gutter write waits for the migration, and the end file has both", async () => {
  current = themeOf("carbon", { glass: true });
  const m = mount();
  const hasStatus = (text) => Boolean(node(JSON.parse(text), "status"));
  // The migration's write (from a file with `status` to one without) is held until the test lets it land.
  let land = null;
  state.writeTextFile = (path, text, expected) => {
    writes.push([path, text, expected]);
    if (!land && expected !== null && hasStatus(expected) && !hasStatus(text)) {
      return new Promise((resolve, reject) => { land = () => diskWrite(path, text, expected).then(resolve, reject); });
    }
    return diskWrite(path, text, expected);
  };
  await frames(m, 4);
  assert.ok(land, "the migration write started");
  assert.equal(writes.length, 1, "no gutter write while the migration is pending");
  land();
  await settle();
  // Herdr reloads the written file.
  state.layout = JSON.parse(state.files[PATH]);
  await frames(m, 4);
  const end = JSON.parse(state.files[PATH]);
  assert.equal(node(end, "work-body").background, gutterColor(current));
  node(end, "work-body").background = "chrome";
  assert.deepEqual(end, MIGRATED, "the end file is the migration, with only the gutter changed");
  assert.equal(writes.length, 2);
});
