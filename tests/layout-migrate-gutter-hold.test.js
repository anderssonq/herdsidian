// ADR-0022, P4, the other direction: while syncGutter is between its read and its write, no layout migration
// starts, and the frames that wait do not spend the migration's tries. Then the migration runs on the file the
// gutter wrote, and the end file has both changes.
// The mounted toolbar (herdsidian-tabs) with the window glass on, a fake disk (null for a missing file) and a cx
// whose sleep ends at once.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./support/mod-stubs.js";
import { gutterColor } from "../lib/glass.js";
import { themeOf } from "./support/themes.js";

// The mod captures the stubs when the kit loads it, so theme() and appHome() read variables set first.
let current = themeOf("carbon", { glass: true });
globalThis.__herdsidianStubs.herdr.theme = () => current;
globalThis.__herdsidianStubs.herdr.appHome = () => "/app";
const { state, mountTabs, settle } = await import("./support/sidebar-kit.js");

const FIXTURE = readFileSync(new URL("./fixtures/layout-1.12.0.json", import.meta.url), "utf8");
const PATH = "/app/layouts/herdsidian.json";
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
const hasStatus = (text) => Boolean(node(JSON.parse(text), "status"));
const gutter = (text) => node(JSON.parse(text), "work-body").background;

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

const diskWrite = state.writeTextFile;
let reads, writes;

async function frames({ view, cx }, n = 3) {
  for (let i = 0; i < n; i++) {
    view.render(cx);
    await settle();
  }
}

beforeEach(() => {
  current = themeOf("carbon", { glass: true });
  state.files = {};
  state.props = {};
});

test("a held gutter write blocks the migration without spending its tries; then the file gets both", async () => {
  // The live layout shows no status block yet (no migration), its gutter is still `chrome`: the gutter is due.
  state.props = {};
  state.layout = structuredClone(MIGRATED);
  state.files = { [PATH]: FIXTURE };
  reads = [];
  writes = [];
  let land = null, migrationWrites = 0;
  state.readTextFile = async (path) => { reads.push(path); return path in state.files ? state.files[path] : null; };
  state.writeTextFile = (path, text, expected) => {
    writes.push([path, text, expected]);
    const migration = expected !== null && hasStatus(expected) && !hasStatus(text);
    // The gutter's write is held until the test lets it land.
    if (!migration && !land) {
      return new Promise((resolve, reject) => { land = () => diskWrite(path, text, expected).then(resolve, reject); });
    }
    // The migration's first 3 writes lose their swap: only the full budget of 1 + 3 tries reaches the file.
    if (migration && ++migrationWrites <= 3) return Promise.reject(new Error(`stale snapshot ${path}`));
    return diskWrite(path, text, expected);
  };
  const m = mountTabs();
  state.shared.layout = "herdsidian";
  m.cx.sleep = async () => {};
  await frames(m, 3);
  assert.ok(land, "the gutter write started and is held");
  assert.equal(writes.length, 1);
  assert.equal(reads.length, 1, "the gutter's read");

  // Herdr now shows a 1.12 tree (the old status block) while the gutter write is pending.
  state.layout = JSON.parse(FIXTURE);
  await frames(m, 6);
  assert.equal(reads.length, 1, "no migration read while the gutter write is pending");
  assert.equal(writes.length, 1, "no migration write while the gutter write is pending");

  land();
  await settle();
  assert.equal(gutter(state.files[PATH]), gutterColor(current), "the gutter write landed");
  await frames(m, 10);
  assert.equal(migrationWrites, 4, "the migration still had its first write and 3 retries");
  const end = JSON.parse(state.files[PATH]);
  assert.equal(node(end, "work-body").background, gutterColor(current));
  node(end, "work-body").background = "chrome";
  assert.deepEqual(end, MIGRATED, "the end file is the migration, with the gutter hex kept");
});
