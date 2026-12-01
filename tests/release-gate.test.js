// The start gate as data (AC16, AC17, AC24, AC25, AC26, critical): releaseGate gives one page at most from the
// stored record and the version list, versions compare as numbers, and the toolbar opens the welcome once per install.
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, settle, cxWithSleep, startToolbar, RELEASE } from "./support/onboarding-kit.js";

// Loaded in each test, so a missing module or export fails each test, not the whole file.
const lib = () => import("../lib/release.js");

const FIVE_RELEASES = Object.freeze(["1.4.0", "1.3.0", "1.2.0", "1.1.0", "1.0.0"]);
const ROOT = deepFreeze({ id: "root", children: [{ id: "herdsidian", size: { px: 380 } }] });
const WELCOME_OVERLAY = deepFreeze({ mod: "herdsidian", kind: "window", key: "herdsidian-release", width: 560, height: 620, props: { release: { page: "welcome" } } });
const LEGACY = ["herdsidian.settings", "herdsidian.sidebar", "herdsidian.sidebar-layout", "herdsidian.vault"];

function deepFreeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

// A test-side numeric compare, independent of the module under test.
const parts = (v) => v.split(".").map(Number);
const newer = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

// ---- AC16 and AC24: every row of the gate table, with `installed` and `releases` injected ----

test("AC24: a record with S 1.1.0 and I 1.3.0 opens the notes of 1.3.0 and 1.2.0, newest first, and stores lastSeen I", async () => {
  const { releaseGate } = await lib();
  const record = deepFreeze({ welcomed: true, lastSeen: "1.1.0" });
  assert.deepEqual(releaseGate({ record, existing: true, installed: "1.3.0", releases: FIVE_RELEASES }), {
    open: { page: "notes", versions: ["1.3.0", "1.2.0"] },
    record: { welcomed: true, lastSeen: "1.3.0" },
  });
});

test("AC24: S < I keeps a stored welcomed false and ignores `existing`", async () => {
  const { releaseGate } = await lib();
  const record = deepFreeze({ welcomed: false, lastSeen: "1.1.0" });
  for (const existing of [false, true]) {
    assert.deepEqual(releaseGate({ record, existing, installed: "1.3.0", releases: FIVE_RELEASES }), {
      open: { page: "notes", versions: ["1.3.0", "1.2.0"] },
      record: { welcomed: false, lastSeen: "1.3.0" },
    }, `existing ${existing}`);
  }
});

test("AC24, AC25: S 1.9.0 and I 1.10.0 open 1.10.0 and 1.9.1 (numeric, not string, order)", async () => {
  const { releaseGate } = await lib();
  const releases = deepFreeze(["1.10.0", "1.9.1", "1.9.0", "1.8.0"]);
  const record = deepFreeze({ welcomed: true, lastSeen: "1.9.0" });
  assert.deepEqual(releaseGate({ record, existing: true, installed: "1.10.0", releases }), {
    open: { page: "notes", versions: ["1.10.0", "1.9.1"] },
    record: { welcomed: true, lastSeen: "1.10.0" },
  });
});

test("AC24: a range with no release (S 1.3.0, I 1.3.1 not in the list) opens nothing and stores lastSeen 1.3.1", async () => {
  const { releaseGate } = await lib();
  const record = deepFreeze({ welcomed: true, lastSeen: "1.3.0" });
  assert.deepEqual(releaseGate({ record, existing: true, installed: "1.3.1", releases: FIVE_RELEASES }), {
    open: null,
    record: { welcomed: true, lastSeen: "1.3.1" },
  });
});

test("AC24: I = S opens nothing and writes nothing", async () => {
  const { releaseGate } = await lib();
  const record = deepFreeze({ welcomed: true, lastSeen: "1.3.0" });
  assert.deepEqual(releaseGate({ record, existing: true, installed: "1.3.0", releases: FIVE_RELEASES }), { open: null, record: null });
});

test("AC24, AC25: a stored v1.3.0 equals I 1.3.0: nothing opens, nothing is written", async () => {
  const { releaseGate } = await lib();
  const record = deepFreeze({ welcomed: true, lastSeen: "v1.3.0" });
  assert.deepEqual(releaseGate({ record, existing: true, installed: "1.3.0", releases: FIVE_RELEASES }), { open: null, record: null });
});

test("AC24: I < S (downgrade) opens nothing and writes nothing, so lastSeen never goes down", async () => {
  const { releaseGate } = await lib();
  const record = deepFreeze({ welcomed: true, lastSeen: "1.4.0" });
  assert.deepEqual(releaseGate({ record, existing: true, installed: "1.3.0", releases: FIVE_RELEASES }), { open: null, record: null });
});

test("AC24, AC25: S 1.10.0 and I 1.9.0 is a downgrade (numeric compare): null, null", async () => {
  const { releaseGate } = await lib();
  const releases = deepFreeze(["1.10.0", "1.9.1", "1.9.0", "1.8.0"]);
  const record = deepFreeze({ welcomed: true, lastSeen: "1.10.0" });
  assert.deepEqual(releaseGate({ record, existing: true, installed: "1.9.0", releases }), { open: null, record: null });
});

test("AC24, AC25: a stored v1.1.0 compares as 1.1.0 and an installed v1.3.0 is written without its v", async () => {
  const { releaseGate } = await lib();
  const record = deepFreeze({ welcomed: true, lastSeen: "v1.1.0" });
  assert.deepEqual(releaseGate({ record, existing: true, installed: "v1.3.0", releases: FIVE_RELEASES }), {
    open: { page: "notes", versions: ["1.3.0", "1.2.0"] },
    record: { welcomed: true, lastSeen: "1.3.0" },
  });
});

test("AC16 row 1: no record and no existing stores opens the welcome and stores { welcomed: true, lastSeen: I }", async () => {
  const { releaseGate } = await lib();
  for (const record of [undefined, null]) {
    assert.deepEqual(releaseGate({ record, existing: false, installed: "1.3.0", releases: FIVE_RELEASES }), {
      open: { page: "welcome" },
      record: { welcomed: true, lastSeen: "1.3.0" },
    }, `record ${record}`);
  }
});

test("AC16 row 2: no record and existing stores opens the notes of every V with 1.3.0 < V <= I, newest first", async () => {
  const { releaseGate } = await lib();
  const releases = deepFreeze(["1.5.0", "1.4.0", "1.3.1", "1.3.0", "1.2.0"]);
  for (const record of [undefined, null]) {
    assert.deepEqual(releaseGate({ record, existing: true, installed: "1.4.0", releases }), {
      open: { page: "notes", versions: ["1.4.0", "1.3.1"] },
      record: { welcomed: false, lastSeen: "1.4.0" },
    }, `record ${record}`);
  }
});

test("AC16 row 2: no record, existing stores and no release above 1.3.0 opens nothing and stores the record", async () => {
  const { releaseGate } = await lib();
  assert.deepEqual(releaseGate({ record: undefined, existing: true, installed: "1.3.0", releases: FIVE_RELEASES }), {
    open: null,
    record: { welcomed: false, lastSeen: "1.3.0" },
  });
});

// Version-agnostic: later releases go at the front of RELEASES; the exact list is checked by lint-release.test.js.
test("AC16 row 2: with the real constants, an existing user with no record gets the notes of every release above 1.3.0", async () => {
  const { releaseGate, RELEASES, HERDSIDIAN_VERSION, LAST_UNRECORDED } = await lib();
  assert.deepEqual(RELEASES.slice(-5), ["1.4.0", "1.3.0", "1.2.0", "1.1.0", "1.0.0"]);
  for (let i = 1; i < RELEASES.length; i++) assert.ok(newer(RELEASES[i - 1], RELEASES[i]), `${RELEASES[i - 1]} > ${RELEASES[i]}`);
  assert.equal(HERDSIDIAN_VERSION, RELEASES[0]);
  assert.equal(LAST_UNRECORDED, "1.3.0");
  const versions = RELEASES.filter((v) => newer(v, "1.3.0"));
  assert.ok(versions.includes("1.4.0"));
  assert.deepEqual(releaseGate({ record: undefined, existing: true }), {
    open: { page: "notes", versions },
    record: { welcomed: false, lastSeen: HERDSIDIAN_VERSION },
  });
});

test("AC16: an installed value that is not a version opens nothing and writes nothing", async () => {
  const { releaseGate } = await lib();
  for (const installed of ["1.4", "abc", "", null, 14]) {
    for (const record of [undefined, deepFreeze({ welcomed: true, lastSeen: "1.1.0" })]) {
      assert.deepEqual(releaseGate({ record, existing: false, installed, releases: FIVE_RELEASES }), { open: null, record: null },
        `installed ${JSON.stringify(installed)}, record ${JSON.stringify(record)}`);
    }
  }
});

// ---- AC25: numeric compare and bad stored values ----

test("AC25: compareVersions is numeric per part: 1.10.0 > 1.9.0", async () => {
  const { compareVersions } = await lib();
  assert.equal(compareVersions("1.10.0", "1.9.0"), 1);
  assert.equal(compareVersions("1.9.0", "1.10.0"), -1);
});

test("AC25: compareVersions: 2.0.0 > 1.99.99, and 1.3.0 = v1.3.0", async () => {
  const { compareVersions } = await lib();
  assert.equal(compareVersions("2.0.0", "1.99.99"), 1);
  assert.equal(compareVersions("1.99.99", "2.0.0"), -1);
  assert.equal(compareVersions("1.3.0", "v1.3.0"), 0);
  assert.equal(compareVersions("v1.3.0", "1.3.0"), 0);
  assert.equal(compareVersions("1.3.0", "1.3.0"), 0);
});

test("AC25: parseVersion reads x.y.z and v-x.y.z; anything else is null, and nothing throws", async () => {
  const { parseVersion, compareVersions } = await lib();
  assert.deepEqual(parseVersion("1.10.0"), [1, 10, 0]);
  assert.deepEqual(parseVersion("v1.3.0"), [1, 3, 0]);
  const hostile = { toString() { throw new Error("no string"); } };
  for (const bad of [null, undefined, "", "abc", "1.3", "1.3.0.1", "1.a.0", 13, 1.3, {}, ["1", "3", "0"], hostile]) {
    assert.equal(parseVersion(bad), null, `parseVersion(${String(typeof bad === "object" && bad ? "object" : bad)})`);
    assert.equal(compareVersions(bad, "1.3.0"), null);
    assert.equal(compareVersions("1.3.0", bad), null);
  }
});

test("AC25: a stored lastSeen that is not a version opens no notes, no welcome, and is rewritten to I", async () => {
  const { releaseGate } = await lib();
  for (const lastSeen of [null, "", "abc", "1.3", 13]) {
    for (const existing of [false, true]) {
      const record = deepFreeze({ welcomed: true, lastSeen });
      assert.deepEqual(releaseGate({ record, existing, installed: "1.3.0", releases: FIVE_RELEASES }), {
        open: null,
        record: { welcomed: true, lastSeen: "1.3.0" },
      }, `lastSeen ${JSON.stringify(lastSeen)}, existing ${existing}`);
    }
  }
});

test("AC25: a bad lastSeen keeps welcomed only when it is exactly true", async () => {
  const { releaseGate } = await lib();
  for (const [welcomed, kept] of [[false, false], ["yes", false], [1, false], [undefined, false], [true, true]]) {
    const record = deepFreeze({ welcomed, lastSeen: "abc" });
    assert.deepEqual(releaseGate({ record, existing: true, installed: "1.3.0", releases: FIVE_RELEASES }), {
      open: null,
      record: { welcomed: kept, lastSeen: "1.3.0" },
    }, `welcomed ${JSON.stringify(welcomed)}`);
  }
});

test("AC25: a record with no lastSeen ({} or { welcomed: true }) opens no page and is rewritten to I", async () => {
  const { releaseGate } = await lib();
  for (const record of [deepFreeze({}), deepFreeze({ welcomed: true })]) {
    for (const existing of [false, true]) {
      assert.deepEqual(releaseGate({ record, existing, installed: "1.3.0", releases: FIVE_RELEASES }), {
        open: null,
        record: { welcomed: record.welcomed === true, lastSeen: "1.3.0" },
      }, `record ${JSON.stringify(record)}, existing ${existing}`);
    }
  }
});

test("AC25: a record that is a string, an array or a number opens nothing and is rewritten whole", async () => {
  const { releaseGate } = await lib();
  for (const record of ["1.2.0", deepFreeze(["1.2.0"]), 13]) {
    for (const existing of [false, true]) {
      assert.deepEqual(releaseGate({ record, existing, installed: "1.3.0", releases: FIVE_RELEASES }), {
        open: null,
        record: { welcomed: false, lastSeen: "1.3.0" },
      }, `record ${JSON.stringify(record)}, existing ${existing}`);
    }
  }
});

test("AC25: the gate never throws and never mutates its inputs", async () => {
  const { releaseGate } = await lib();
  const hostile = { toString() { throw new Error("no string"); } };
  const records = [undefined, null, 0, false, "", "x", [], {}, Object.create(null), { lastSeen: hostile }, { welcomed: true, lastSeen: { major: 1 } }];
  for (const record of records) {
    const frozen = deepFreeze(record);
    const releases = deepFreeze([...FIVE_RELEASES]);
    assert.doesNotThrow(() => releaseGate({ record: frozen, existing: true, installed: "1.3.0", releases }));
    assert.deepEqual(releases, FIVE_RELEASES);
  }
});

// ---- AC26: one page at most, never the welcome with a record, never the notes on a fresh install ----

const SWEEP_RECORDS = [
  undefined, null,
  { welcomed: true, lastSeen: "1.1.0" }, { welcomed: false, lastSeen: "1.4.0" }, { lastSeen: "9.0.0" },
  { welcomed: true, lastSeen: "v1.2.0" }, { welcomed: true, lastSeen: null }, { welcomed: false, lastSeen: "1.3" },
  "1.2.0", [], 13, {},
].map(deepFreeze);
const SWEEP_INSTALLED = ["1.0.0", "1.2.0", "1.3.0", "1.3.1", "1.4.0", "2.0.0", "bad"];

function eachRow(fn) {
  for (const record of SWEEP_RECORDS) {
    for (const existing of [false, true]) {
      for (const installed of SWEEP_INSTALLED) fn({ record, existing, installed });
    }
  }
}

test("AC26: for every row, open is null or exactly one page, and never the welcome with a record present", async () => {
  const { releaseGate } = await lib();
  eachRow(({ record, existing, installed }) => {
    const where = `record ${JSON.stringify(record)}, existing ${existing}, installed ${installed}`;
    const { open } = releaseGate({ record, existing, installed, releases: FIVE_RELEASES });
    if (open === null) return;
    if (open.page === "welcome") {
      assert.deepEqual(open, { page: "welcome" }, where);
      assert.ok(record === undefined || record === null, `welcome with a record present: ${where}`);
    } else {
      assert.equal(open.page, "notes", where);
      assert.deepEqual(Object.keys(open).sort(), ["page", "versions"], where);
      assert.ok(Array.isArray(open.versions) && open.versions.length > 0, where);
      assert.ok(open.versions.every((v) => FIVE_RELEASES.includes(v)), where);
    }
  });
});

test("AC26: a fresh install (no record, existing false) never opens the notes", async () => {
  const { releaseGate } = await lib();
  for (const record of [undefined, null]) {
    for (const installed of SWEEP_INSTALLED) {
      const { open } = releaseGate({ record, existing: false, installed, releases: FIVE_RELEASES });
      assert.notEqual(open?.page, "notes", `installed ${installed}`);
    }
  }
});

test("AC24, AC26: for every row with a valid stored lastSeen, the written lastSeen never goes down", async () => {
  const { releaseGate } = await lib();
  eachRow(({ record, existing, installed }) => {
    const stored = record?.lastSeen;
    if (typeof stored !== "string" || !/^v?\d+\.\d+\.\d+$/.test(stored)) return;
    const written = releaseGate({ record, existing, installed, releases: FIVE_RELEASES }).record;
    if (written === null) return;
    assert.ok(!newer(stored.replace(/^v/, ""), written.lastSeen), `${stored} -> ${written.lastSeen}`);
  });
});

// ---- AC17: hasLegacyStores, the overlay spec, and the toolbar ----

test("AC17: hasLegacyStores counts each of the four keys alone, any non-null value, and nothing else", async () => {
  const { hasLegacyStores, LEGACY_STORES } = await lib();
  assert.deepEqual(LEGACY_STORES, LEGACY);
  for (const key of ["herdsidian.sidebar-layout", "herdsidian.vault", "herdsidian.sidebar", "herdsidian.settings"]) {
    for (const value of [{ order: ["git", "notes", "changes", "files"] }, "/vault/my notes", {}, false, 0]) {
      assert.equal(hasLegacyStores((k) => (k === key ? value : undefined)), true, `${key} = ${JSON.stringify(value)}`);
    }
    assert.equal(hasLegacyStores((k) => (k === key ? null : undefined)), false, `${key} = null`);
  }
  assert.equal(hasLegacyStores(() => undefined), false);
  const others = { "herdsidian.release": { welcomed: true, lastSeen: "1.3.0" }, "herdsidian.sidebar-hidden": ["git"], "herdsidian.marks": {} };
  assert.equal(hasLegacyStores((k) => others[k]), false);
});

test("AC17: releaseOverlay is the keyed herdsidian window for both pages", async () => {
  const { releaseOverlay } = await lib();
  assert.deepEqual(releaseOverlay({ page: "welcome" }), WELCOME_OVERLAY);
  const notes = { page: "notes", versions: ["1.4.0", "1.3.0"] };
  assert.deepEqual(releaseOverlay(notes), { ...WELCOME_OVERLAY, props: { release: notes } });
});

test("AC17: empty stores: the toolbar opens exactly one welcome window and stores the record", async () => {
  const { HERDSIDIAN_VERSION } = await lib();
  await startToolbar({ shared: {} });
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
  assert.deepEqual(state.shared[RELEASE], { welcomed: true, lastSeen: HERDSIDIAN_VERSION });
});

test("AC17: three more renders of the same copy open no second window", async () => {
  const { view, cx } = await startToolbar({ shared: {} });
  view.render(cx); view.render(cx); view.render(cx);
  await settle();
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
});

test("AC17: a second toolbar copy in the same start opens no second window", async () => {
  const first = await startToolbar({ shared: {} });
  const opened = state.overlays.map((o) => o.spec);
  const { default: Tabs } = await import("../mods/herdsidian-tabs/main.js");
  const second = new Tabs(), cx = cxWithSleep();
  second.init({}, cx);
  second.render(cx);
  first.view.render(first.cx);
  await settle();
  assert.deepEqual(opened, [WELCOME_OVERLAY]);
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
});

test("AC17: two copies that both render before either gate runs open exactly one window", async () => {
  state.shared = {}; state.overlays = []; state.runs = []; state.commands = []; state.props = {};
  state.layout = ROOT;
  const { default: Tabs } = await import("../mods/herdsidian-tabs/main.js");
  const a = new Tabs(), b = new Tabs(), cxA = cxWithSleep(), cxB = cxWithSleep();
  a.init({}, cxA); b.init({}, cxB);
  a.render(cxA); b.render(cxB);
  await settle();
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
});

test("AC17: a new copy after a restart (stores kept, fresh module) opens nothing", async () => {
  const { HERDSIDIAN_VERSION } = await lib();
  await startToolbar({ shared: {} });
  assert.equal(state.overlays.length, 1);
  const kept = structuredClone(state.shared);
  state.shared = kept; state.overlays = []; state.runs = []; state.commands = []; state.props = {};
  state.layout = ROOT;
  // A new module instance: nothing in memory survives, only the stores.
  const { default: Tabs } = await import("../mods/herdsidian-tabs/main.js?restart=1");
  const view = new Tabs(), cx = cxWithSleep();
  view.init({}, cx);
  view.render(cx);
  await settle();
  assert.deepEqual(state.overlays, []);
  assert.deepEqual(state.shared[RELEASE], { welcomed: true, lastSeen: HERDSIDIAN_VERSION });
});

test("AC17: a new copy after a restart through startToolbar (stores kept) opens nothing", async () => {
  await startToolbar({ shared: {} });
  assert.equal(state.overlays.length, 1);
  await startToolbar({ shared: state.shared });
  assert.deepEqual(state.overlays, []);
});

test("AC17: a record present, the window never closed, opens no window and leaves the record as stored", async () => {
  const { HERDSIDIAN_VERSION } = await lib();
  const record = deepFreeze({ welcomed: true, lastSeen: HERDSIDIAN_VERSION });
  await startToolbar({ shared: { [RELEASE]: record } });
  assert.deepEqual(state.overlays, []);
  assert.equal(state.shared[RELEASE], record);
  assert.deepEqual(state.shared[RELEASE], { welcomed: true, lastSeen: HERDSIDIAN_VERSION });
});

test("AC24, AC17: a stored older record (1.3.0) opens exactly one notes window, then a restart opens nothing", async () => {
  const { HERDSIDIAN_VERSION, RELEASES } = await lib();
  await startToolbar({ shared: { [RELEASE]: { welcomed: true, lastSeen: "1.3.0" } } });
  const versions = RELEASES.filter((v) => newer(v, "1.3.0") && !newer(v, HERDSIDIAN_VERSION));
  assert.deepEqual(state.overlays.map((o) => o.spec), [{ ...WELCOME_OVERLAY, props: { release: { page: "notes", versions } } }]);
  assert.deepEqual(state.shared[RELEASE], { welcomed: true, lastSeen: HERDSIDIAN_VERSION });
  await startToolbar({ shared: state.shared });
  assert.deepEqual(state.overlays, []);
});

test("AC17: a herdsidian block that is hidden in the layout still runs the gate: one welcome, record stored", async () => {
  const { HERDSIDIAN_VERSION } = await lib();
  await startToolbar({ shared: {}, layout: { id: "root", children: [{ id: "terminal", size: { px: 600 } }, { id: "herdsidian", hidden: true, size: { px: 380 } }] } });
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
  assert.deepEqual(state.shared[RELEASE], { welcomed: true, lastSeen: HERDSIDIAN_VERSION });
});

// Decision 5: the record is written before the window opens, so a failed open never shows it twice.
test("AC17: the record is already stored when the window opens", async () => {
  const { HERDSIDIAN_VERSION } = await lib();
  state.shared = {}; state.runs = []; state.commands = []; state.props = {};
  state.layout = ROOT;
  const seen = [];
  state.overlays = [];
  state.overlays.push = function (entry) { seen.push(state.shared[RELEASE]); return Array.prototype.push.call(this, entry); };
  const { default: Tabs } = await import("../mods/herdsidian-tabs/main.js");
  const view = new Tabs(), cx = cxWithSleep();
  view.init({}, cx);
  view.render(cx);
  await settle();
  assert.deepEqual(seen, [{ welcomed: true, lastSeen: HERDSIDIAN_VERSION }]);
});

test("AC16, AC17: an existing user with no record gets the notes window, not the welcome", async () => {
  const { HERDSIDIAN_VERSION, RELEASES } = await lib();
  await startToolbar({ shared: { "herdsidian.sidebar-layout": { order: ["git", "notes", "changes", "files"], split: null, splitTop: 0.5 } } });
  const versions = RELEASES.filter((v) => newer(v, "1.3.0") && !newer(v, HERDSIDIAN_VERSION));
  assert.deepEqual(state.overlays.map((o) => o.spec), [{ ...WELCOME_OVERLAY, props: { release: { page: "notes", versions } } }]);
  assert.deepEqual(state.shared[RELEASE], { welcomed: false, lastSeen: HERDSIDIAN_VERSION });
});

test("AC17: a herdsidian block nested two levels deep (root row -> column -> block) opens exactly one welcome", async () => {
  const { HERDSIDIAN_VERSION } = await lib();
  const nested = {
    id: "root",
    children: [
      { id: "terminal", size: { px: 600 } },
      { id: "column", children: [{ id: "herdsidian-tabs", size: { px: 32 } }, { id: "herdsidian", size: { px: 380 } }] },
    ],
  };
  const { view, cx } = await startToolbar({ shared: {}, layout: nested });
  view.render(cx);
  await settle();
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
  assert.deepEqual(state.shared[RELEASE], { welcomed: true, lastSeen: HERDSIDIAN_VERSION });
});

// With no herdsidian block nothing happens; the first render that finds the block runs the gate once.
// Ids that start with "herdsidian" but are not the block must not count.
test("AC17: a layout with other blocks but no herdsidian block opens no window and writes no record", async () => {
  const others = { id: "root", children: [{ id: "terminal", size: { px: 600 } }, { id: "herdsidian-tabs", size: { px: 32 } }, { id: "herdsidian-status", size: { px: 24 } }] };
  const { view, cx } = await startToolbar({ shared: {}, layout: others });
  assert.deepEqual(state.overlays, []);
  assert.equal(RELEASE in state.shared, false);
  state.layout = ROOT;
  view.render(cx); view.render(cx);
  await settle();
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
});

test("AC17: an empty layout (herdr-app check) opens no window and writes no record", async () => {
  const { view, cx } = await startToolbar({ shared: {}, layout: { id: "root", children: [] } });
  view.render(cx);
  await settle();
  assert.deepEqual(state.overlays, []);
  assert.equal(RELEASE in state.shared, false);
  state.layout = ROOT;
  view.render(cx);
  await settle();
  assert.deepEqual(state.overlays.map((o) => o.spec), [WELCOME_OVERLAY]);
});
