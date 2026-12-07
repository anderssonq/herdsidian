// ADR-0022, U2: syncLayout writes the migration with the compare-and-swap of syncGutter: it reads the file,
// migrates the text, and writes it once, only if the file is still the text it read. It never throws.
// A fake disk with Herdr's writeTextFile rule: the write rejects when the file is no longer `expected`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migrateLayout, syncLayout } from "../lib/layout-migrate.js";

const FIXTURE = readFileSync(new URL("./fixtures/layout-1.12.0.json", import.meta.url), "utf8");
const PATH = "/app/layouts/herdsidian.json";

// A file map, its reads and its write attempts ([path, text, expected]).
function disk(files = { [PATH]: FIXTURE }) {
  const d = { files: { ...files }, reads: [], writes: [] };
  d.read = async (path) => { d.reads.push(path); return path in d.files ? d.files[path] : null; };
  d.write = async (path, text, expected) => {
    d.writes.push([path, text, expected]);
    const now = path in d.files ? d.files[path] : null;
    if (now !== expected) throw new Error(`stale snapshot ${path}`);
    d.files[path] = text;
    return null;
  };
  return d;
}
const sync = (d) => syncLayout({ path: PATH, read: d.read, write: d.write });

test("a 1.12 file is written once, checked against the text that was read", async () => {
  const d = disk();
  assert.equal(await sync(d), "written");
  assert.equal(d.writes.length, 1);
  const [path, text, expected] = d.writes[0];
  assert.equal(path, PATH);
  assert.equal(expected, FIXTURE, "the write is checked against the text read");
  assert.equal(text, migrateLayout(FIXTURE).text);
  assert.equal(d.files[PATH], migrateLayout(FIXTURE).text);
  assert.deepEqual(d.reads, [PATH]);
});

test("a second start changes nothing more", async () => {
  const d = disk();
  assert.equal(await sync(d), "written");
  const after = d.files[PATH];
  assert.equal(await sync(d), "same");
  assert.equal(d.writes.length, 1);
  assert.equal(d.files[PATH], after);
});

test("an already migrated file: same, no write", async () => {
  const done = migrateLayout(FIXTURE).text;
  const d = disk({ [PATH]: done });
  assert.equal(await sync(d), "same");
  assert.equal(d.writes.length, 0);
  assert.equal(d.files[PATH], done);
});

test("a file that is not the 1.12 shape: same, no write", async () => {
  const tree = JSON.parse(FIXTURE);
  tree.children[0].children[0].content.mod = "workspace-chrome"; // brand on another mod
  const own = JSON.stringify(tree, null, 2) + "\n";
  const d = disk({ [PATH]: own });
  assert.equal(await sync(d), "same");
  assert.equal(d.writes.length, 0);
  assert.equal(d.files[PATH], own);
});

test("a missing file (read gives null): same, no write, no file made", async () => {
  const d = disk({});
  assert.equal(await sync(d), "same");
  assert.equal(d.writes.length, 0);
  assert.deepEqual(d.files, {});
});

test("a read that rejects or throws: same, no write, no throw", async () => {
  for (const read of [async () => { throw new Error("EACCES"); }, () => { throw new Error("EIO"); }]) {
    const d = disk();
    let result;
    await assert.doesNotReject(async () => { result = await syncLayout({ path: PATH, read, write: d.write }); });
    assert.equal(result, "same");
    assert.equal(d.writes.length, 0);
    assert.equal(d.files[PATH], FIXTURE);
  }
});

test("a read that gives text that is not JSON: same, no write", async () => {
  const d = disk({ [PATH]: "{" });
  assert.equal(await sync(d), "same");
  assert.equal(d.writes.length, 0);
});

test("a lost swap (the file changed after the read): lost, one write attempt, the other writer's text stays", async () => {
  const d = disk();
  const other = FIXTURE.replace('"hs_carbon"', '"hs_nord"');
  const read = async (path) => { const text = await d.read(path); d.files[PATH] = other; return text; };
  const result = await syncLayout({ path: PATH, read, write: d.write });
  assert.equal(result, "lost");
  assert.equal(d.writes.length, 1, "no second try inside one call");
  assert.equal(d.writes[0][2], FIXTURE);
  assert.equal(d.files[PATH], other);
});

test("a write that rejects or throws for another reason: lost, no throw", async () => {
  for (const write of [async () => { throw new Error("ENOSPC"); }, () => { throw new Error("EROFS"); }]) {
    const d = disk();
    let result;
    await assert.doesNotReject(async () => { result = await syncLayout({ path: PATH, read: d.read, write }); });
    assert.equal(result, "lost");
    assert.equal(d.files[PATH], FIXTURE);
  }
});

test("two calls racing on one file: one write wins and the file ends migrated once", async () => {
  const d = disk();
  // Both reads answer only after both have started, so both read the 1.12 text.
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  let started = 0;
  const read = async (path) => { const text = await d.read(path); if (++started === 2) open(); await gate; return text; };
  const results = await Promise.all([
    syncLayout({ path: PATH, read, write: d.write }),
    syncLayout({ path: PATH, read, write: d.write }),
  ]);
  assert.deepEqual([...results].sort(), ["lost", "written"]);
  assert.equal(d.writes.length, 2);
  assert.ok(d.writes.every(([, , expected]) => expected === FIXTURE));
  assert.equal(d.files[PATH], migrateLayout(FIXTURE).text);
  assert.equal(await sync(d), "same", "a later start finds nothing to do");
});
