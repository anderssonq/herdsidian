// ADR-0022 in Herdr's QuickJS: there is no `structuredClone` there, and a migration that throws never runs.
// Each module copy (lib/ and the herdsidian-tabs copy) is loaded fresh with `globalThis.structuredClone`
// deleted, and must still migrate the 1.12 file. Then a failure inside migrateLayout (JSON.stringify throws
// once) must give the input back unchanged, and syncLayout must resolve "same", never reject.
// Every stubbed global is put back.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FIXTURE = readFileSync(new URL("./fixtures/layout-1.12.0.json", import.meta.url), "utf8");
const PATH = "/app/layouts/herdsidian.json";
const COPIES = ["../lib/layout-migrate.js", "../mods/herdsidian-tabs/layout-migrate.js"];

const realClone = globalThis.structuredClone;
const realStringify = JSON.stringify;
after(() => {
  globalThis.structuredClone = realClone;
  JSON.stringify = realStringify;
});

// A JSON copy: the test itself must not need structuredClone either.
const copy = (value) => JSON.parse(realStringify(value));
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

// The spec's field list (U1, P1), applied to a copy of the 1.12 tree.
function migrated(tree) {
  const next = copy(tree);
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
  brand.parent.children.splice(brand.parent.children.indexOf(brand.node) + 1, 0,
    { id: "sidebar-search", type: "block", content: { mod: "herdsidian-chrome", props: { search: true } }, size: { px: 38 } });
  return next;
}
const MIGRATED = migrated(JSON.parse(FIXTURE));
const MIGRATED_TEXT = realStringify(MIGRATED, null, 2) + "\n";

// A fake disk with Herdr's compare-and-swap write.
function disk(text = FIXTURE) {
  const d = { files: { [PATH]: text }, writes: 0 };
  d.read = async (path) => (path in d.files ? d.files[path] : null);
  d.write = async (path, next, expected) => {
    d.writes += 1;
    if ((path in d.files ? d.files[path] : null) !== expected) throw new Error(`stale snapshot ${path}`);
    d.files[path] = next;
    return null;
  };
  return d;
}

// A fresh instance of the module copy, loaded while structuredClone does not exist.
let fresh = 0;
async function load(rel) {
  delete globalThis.structuredClone;
  fresh += 1;
  return import(`${rel}?nostructured=${fresh}`);
}

for (const rel of COPIES) {
  test(`${rel}: with no structuredClone the 1.12 file is migrated, and twice is once`, async () => {
    try {
      const { migrateLayout } = await load(rel);
      assert.equal(typeof globalThis.structuredClone, "undefined");
      let once;
      assert.doesNotThrow(() => { once = migrateLayout(FIXTURE); });
      assert.equal(once.changed, true);
      assert.deepEqual(JSON.parse(once.text), MIGRATED);
      assert.equal(once.text, MIGRATED_TEXT);
      const twice = migrateLayout(once.text);
      assert.equal(twice.changed, false);
      assert.equal(twice.text, once.text);
    } finally {
      globalThis.structuredClone = realClone;
    }
  });

  test(`${rel}: with no structuredClone syncLayout writes the migration`, async () => {
    try {
      const { syncLayout } = await load(rel);
      const d = disk();
      const result = await syncLayout({ path: PATH, read: d.read, write: d.write });
      assert.equal(result, "written");
      assert.equal(d.writes, 1);
      assert.deepEqual(JSON.parse(d.files[PATH]), MIGRATED);
    } finally {
      globalThis.structuredClone = realClone;
    }
  });

  test(`${rel}: a failure inside migrateLayout gives the input back unchanged, with no throw`, async () => {
    const { migrateLayout } = await import(`${rel}?fail=${++fresh}`);
    let out, threw = null;
    JSON.stringify = () => { JSON.stringify = realStringify; throw new Error("stringify failed"); };
    try {
      out = migrateLayout(FIXTURE);
    } catch (error) {
      threw = error;
    } finally {
      JSON.stringify = realStringify;
    }
    assert.equal(threw, null, "migrateLayout never throws");
    assert.equal(out.changed, false);
    assert.equal(out.text, FIXTURE);
  });

  test(`${rel}: a failure inside migrateLayout makes syncLayout resolve "same", never reject`, async () => {
    const { syncLayout } = await import(`${rel}?failsync=${++fresh}`);
    const d = disk();
    JSON.stringify = () => { JSON.stringify = realStringify; throw new Error("stringify failed"); };
    let result, rejected = null;
    try {
      result = await syncLayout({ path: PATH, read: d.read, write: d.write });
    } catch (error) {
      rejected = error;
    } finally {
      JSON.stringify = realStringify;
    }
    assert.equal(rejected, null, "syncLayout never rejects");
    assert.equal(result, "same");
    assert.equal(d.writes, 0);
    assert.equal(d.files[PATH], FIXTURE);
  });
}
