// A Discard card belongs to the layout it was drawn in (critical, locked): AC21 and D8. A switch between normal and full
// width, or a full-width tab that crosses 760 px, closes the card and runs nothing. Two guards do it and each has its own
// tests: "drawn again" tests look at the gate before any press (the render closes the card), and "no new render" tests
// press a kept changes-confirm-yes at once (the confirm refuses). Every "nothing ran" is read from the fake git's exec log.
// Written from the spec and the plan's contracts only.
import { fakeChanges, mountBoth, enter, exit, size, until, FULL, state, reset, settle, deferred, findById, walk, texts } from "./support/changes-ide-kit.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

beforeEach(() => { reset(); state.toasts = []; });

const ROOT = "/work/repo";
const TABLE = { "a.txt": { xy: " M", add: 1, del: 0 }, "b.txt": { xy: " M", add: 2, del: 1 } };

// PR 5's binding arrays: the Discard of a tracked file is U1, then W1.
const G = ["-C", ROOT, "--literal-pathspecs"];
const U1 = [...G, "restore", "--source=HEAD", "--staged", "--", "a.txt"];
const W1 = [...G, "restore", "--worktree", "--", "a.txt"];

const patchOf = (path) => [`diff --git a/${path} b/${path}`, "index 1111111..2222222 100644", `--- a/${path}`, `+++ b/${path}`,
  "@@ -1 +1 @@", "-old", "+new", ""].join("\n");

const argsOf = (calls) => calls.map(([, args]) => args);
const countId = (tree, id) => walk(tree).filter((n) => n.nodeId === id).length;
const holds = (tree, outer, inner) => Boolean(findById(findById(tree, outer), inner));
const isPressRead = (cmd, args) => cmd === "git" && args.includes("hash-object");
const isU1 = (args) => args.includes("restore") && args.includes("--staged");

// Both tabs on a fake git whose diff has text. hold(match) keeps the matching calls waiting until release().
function scene(over = {}) {
  const fake = fakeChanges({ table: TABLE, ...over });
  const inner = state.exec, held = [];
  state.exec = async (cmd, args, opts = {}) => {
    const h = held.find((x) => x.match(cmd, args));
    if (h) { h.started++; await h.promise; }
    const out = await inner(cmd, args, opts);
    if (cmd === "git" && args.includes("-U3") && out.code === 0 && out.stdout === "") return { ...out, stdout: patchOf(args.at(-1)) };
    return out;
  };
  const hold = (match) => {
    const gate = deferred();
    const h = { match, started: 0, promise: gate.promise, release: () => { held.splice(held.indexOf(h), 1); gate.resolve(); } };
    held.push(h);
    return h;
  };
  return { fake, m: mountBoth({ theme: FULL }), hold };
}

// ---- The layouts and the ways between them ----

// A layout: how to set it (layout and record only), the width its tab reports, and whether it has two columns.
const normal = (width = 380) => ({ name: `normal ${width} px`, set: () => exit(width), width, two: false });
const full = (width, by = "key") => ({ name: `full width (${by}) ${width} px`, set: () => enter(by), width, two: width >= 760 });

// Each change is the smallest one that the person's action makes; it draws nothing.
// "layout": only the layout and the record. "size": only the size event. "both": the layout, then the size event.
const WAYS = [
  { from: normal(), to: full(1200), by: "layout" },
  { from: normal(), to: full(1200, "snap"), by: "layout" },
  { from: normal(), to: full(1200), by: "both" },
  { from: normal(900), to: full(900), by: "layout" },
  { from: normal(), to: full(700), by: "both" },
  { from: full(1200), to: normal(), by: "layout" },
  { from: full(1200, "snap"), to: normal(), by: "layout" },
  { from: full(1200), to: normal(), by: "both" },
  { from: full(700), to: normal(), by: "layout" },
  { from: full(1200), to: full(700), by: "size" },
  { from: full(700), to: full(1200), by: "size" },
];
const titleOf = ({ from, to, by }) => `${from.name} → ${to.name} (${{ layout: "the layout alone", size: "the size event alone", both: "the layout and the size event" }[by]})`;

function change(m, tree, { to, by }) {
  if (by !== "size") to.set();
  if (by !== "layout") size(m, tree, to.width);
}

const assertColumns = (tree, place) =>
  assert.equal(Boolean(findById(tree, "changes-ide")), place.two, `${place.name} ${place.two ? "has" : "does not have"} the two columns`);

// The tab drawn and listed in a layout.
async function settleIn(m, place) {
  place.set();
  size(m, m.render(), place.width);
  const tree = await until(() => { const t = m.render(); return findById(t, "change-a.txt") && t; }, `the list at ${place.name}`);
  assertColumns(tree, place);
  return tree;
}

// The new layout reports its size and is drawn: proof that the switch was real.
async function arrive(m, to) {
  size(m, m.render(), to.width);
  m.render();
  await settle();
  const tree = m.render();
  assertColumns(tree, to);
  return tree;
}

// ---- The card ----

async function hoveredDiscard(m) {
  m.hover(findById(m.render(), "change-a.txt"), true);
  await settle();
  const icon = findById(m.render(), "changes-act-discard-a.txt");
  assert.equal(typeof icon?.onClick, "function", "changes-act-discard-a.txt is drawn with on_click");
  return icon;
}

const cardDrawn = (m) => until(() => { const t = m.render(); return findById(t, "changes-confirm") && t; }, "the card of a.txt");

async function openCard(m, place) {
  m.click(await hoveredDiscard(m));
  const card = await cardDrawn(m);
  await settle();
  assert.equal(holds(card, "changes-ide-band", "changes-confirm"), place.two, `at ${place.name} the card is ${place.two ? "" : "not "}in the band`);
  assert.equal(typeof findById(card, "changes-confirm-yes")?.onClick, "function", "changes-confirm-yes has on_click");
  return card;
}

const pressYes = (m, card) => m.click(findById(card, "changes-confirm-yes"));

function assertNoCard(m, tree) {
  assert.equal(m.changes.gate.card, null, "the gate has no card");
  assert.equal(findById(tree, "changes-confirm"), null, "no changes-confirm");
  assert.equal(findById(tree, "changes-ide-band"), null, "no changes-ide-band");
  assert.equal(findById(tree, "changes-result"), null, "no changes-result");
}

function assertNothingRan(fake, m) {
  assert.deepEqual(argsOf(fake.writes()), [], "no git write");
  assert.deepEqual(fake.trashed, [], "no Trash call");
  assert.equal(m.lock.busy, null, "the lock is free");
}

// A press of the kept yes, with nothing drawn before it: no read, no write, no Trash.
async function assertKeptYesIsDead(fake, m, card) {
  const before = fake.calls.length;
  pressYes(m, card);
  await settle();
  await settle();
  assert.deepEqual(argsOf(fake.calls.slice(before)), [], "the kept yes adds no call");
  assertNothingRan(fake, m);
}

async function assertDiscardRuns(fake, m, card) {
  pressYes(m, card);
  await until(() => fake.writes().length >= 2, "U1 and W1");
  await settle();
  assert.deepEqual(argsOf(fake.writes()), [U1, W1]);
  assert.deepEqual(fake.trashed, []);
  assert.equal(m.lock.busy, null, "the lock is free");
  const tree = m.render();
  assert.equal(findById(tree, "changes-confirm"), null, "the card is gone");
  assert.equal(findById(tree, "changes-result"), null, "a success draws no panel");
}

// ---- The layout changes under an open card ----

for (const way of WAYS) {
  test(`AC21 drawn again, ${titleOf(way)}: the render closes the card before any press; a kept yes then adds no call`, async () => {
    const { fake, m } = scene();
    await settleIn(m, way.from);
    const card = await openCard(m, way.from);
    change(m, card, way);
    assertNoCard(m, m.render());
    assertNoCard(m, await arrive(m, way.to));
    await assertKeptYesIsDead(fake, m, card);
    assertNoCard(m, m.render());
  });

  test(`AC21 no new render, ${titleOf(way)}: a kept yes adds no call and closes the card; the next render draws none`, async () => {
    const { fake, m } = scene();
    await settleIn(m, way.from);
    const card = await openCard(m, way.from);
    change(m, card, way);
    await assertKeptYesIsDead(fake, m, card);
    assert.equal(m.changes.gate.card, null, "the press closed the card, with nothing drawn");
    assertNoCard(m, m.render());
    assertNoCard(m, await arrive(m, way.to));
  });
}

test("AC21 there and back, each drawn: the card does not come back and its kept yes adds no call", async () => {
  const { fake, m } = scene();
  const home = normal(), away = full(1200);
  await settleIn(m, home);
  const card = await openCard(m, home);
  away.set();
  m.render();
  await arrive(m, away);
  home.set();
  m.render();
  assertNoCard(m, await arrive(m, home));
  await assertKeptYesIsDead(fake, m, card);
});

test("AC21 a new read of the list applied after the switch, with no render: the kept yes still adds no call", async () => {
  const { fake, m } = scene();
  await settleIn(m, normal());
  const card = await openCard(m, normal());
  enter();
  const reads = fake.count("status");
  await m.apply();
  assert.ok(fake.count("status") > reads, "the watch read again");
  await assertKeptYesIsDead(fake, m, card);
  assertNoCard(m, m.render());
});

// The card opened from the diff header, with the diff open.
for (const way of [WAYS[0], WAYS[5]]) {
  for (const drawn of [true, false]) {
    test(`AC21 with a diff open, ${drawn ? "drawn again" : "no new render"}, ${titleOf(way)}: the card closes and a kept yes adds no call`, async () => {
      const { fake, m } = scene();
      const list = await settleIn(m, way.from);
      m.click(findById(list, "change-a.txt"));
      const diff = await until(() => { const t = m.render(); return findById(t, "diff-act-discard") && t; }, "the diff of a.txt");
      m.click(findById(diff, "diff-act-discard"));
      const card = await cardDrawn(m);
      await settle();
      assert.equal(holds(card, "changes-ide-band", "changes-confirm"), way.from.two, `at ${way.from.name} the card is ${way.from.two ? "" : "not "}in the band`);
      change(m, card, way);
      if (drawn) {
        assertNoCard(m, m.render());
        await settle();
      }
      await assertKeptYesIsDead(fake, m, card);
      assert.equal(m.changes.gate.card, null, "the gate has no card");
      assertNoCard(m, await arrive(m, way.to));
    });
  }
}

// ---- After the switch, a new press works ----

for (const way of [WAYS[0], WAYS[5], WAYS[9], WAYS[10]]) {
  test(`AC21 the person presses again after ${titleOf(way)}: a new card opens there, the old yes stays dead and the new yes runs U1 then W1 once`, async () => {
    const { fake, m } = scene();
    await settleIn(m, way.from);
    const old = await openCard(m, way.from);
    change(m, old, way);
    m.render();
    await arrive(m, way.to);
    const fresh = await openCard(m, way.to);
    await assertKeptYesIsDead(fake, m, old);
    assert.ok(findById(m.render(), "changes-confirm"), "the new card stays open");
    await assertDiscardRuns(fake, m, fresh);
  });
}

// ---- Controls: the same steps with no layout change ----

// The same kind of layout set again as new objects, and a width on the same side of 760 px.
const STAYS = [
  { from: normal(), to: normal(380) },
  { from: normal(), to: normal(600) },
  { from: normal(600), to: normal(900) },
  { from: normal(900), to: normal(380) },
  { from: full(1200), to: full(1200) },
  { from: full(1200, "snap"), to: full(1200, "snap") },
  { from: full(1200), to: full(760) },
  { from: full(700), to: full(759) },
];
for (const { from, to } of STAYS) {
  for (const drawn of [true, false]) {
    test(`AC21 control, ${drawn ? "drawn again" : "no new render"}, ${from.name} → ${to.name}: the card stays and the kept yes runs U1 then W1`, async () => {
      const { fake, m } = scene();
      await settleIn(m, from);
      const card = await openCard(m, from);
      to.set();
      size(m, card, to.width);
      if (drawn) {
        m.render();
        const tree = await arrive(m, to);
        assert.ok(findById(tree, "changes-confirm"), "the card stays open");
        assert.deepEqual(argsOf(fake.writes()), [], "nothing ran before the press");
      }
      await assertDiscardRuns(fake, m, card);
    });
  }
}

// ---- The press read is held while the layout changes ----

for (const way of WAYS) {
  for (const drawn of [true, false]) {
    test(`AC21 a held press read, ${drawn ? "drawn before it answers" : "not drawn before it answers"}, ${titleOf(way)}: no card opens and nothing runs`, async () => {
      const { fake, m, hold } = scene();
      const tree = await settleIn(m, way.from);
      const held = hold(isPressRead);
      m.click(await hoveredDiscard(m));
      await until(() => held.started > 0, "the press read");
      change(m, tree, way);
      if (drawn) {
        m.render();
        await settle();
      }
      held.release();
      await settle();
      await settle();
      assertNoCard(m, m.render());
      assertNoCard(m, await arrive(m, way.to));
      assertNothingRan(fake, m);
    });
  }
}

for (const place of [normal(), full(1200), full(700)]) {
  test(`AC21 control: a held press read at ${place.name} with no layout change opens the card, and its yes runs U1 then W1`, async () => {
    const { fake, m, hold } = scene();
    const tree = await settleIn(m, place);
    const held = hold(isPressRead);
    m.click(await hoveredDiscard(m));
    await until(() => held.started > 0, "the press read");
    place.set();
    size(m, tree, place.width);
    assert.equal(findById(m.render(), "changes-confirm"), null, "no card before the read answers");
    held.release();
    const card = await cardDrawn(m);
    assert.deepEqual(argsOf(fake.writes()), []);
    await assertDiscardRuns(fake, m, card);
  });
}

// ---- The confirm is running while the layout changes ----

// No step has started during the re-check, so the closed card runs nothing (PR 5: a card closed during its re-check).
for (const way of [WAYS[0], WAYS[5], WAYS[9], WAYS[10]]) {
  test(`AC21 a held re-check, drawn again, ${titleOf(way)}: the card closes and no step starts`, async () => {
    const { fake, m, hold } = scene();
    await settleIn(m, way.from);
    const card = await openCard(m, way.from);
    const held = hold(isPressRead);
    pressYes(m, card);
    await until(() => held.started > 0, "the re-check");
    change(m, card, way);
    m.render();
    await settle();
    held.release();
    await settle();
    await settle();
    assertNoCard(m, await arrive(m, way.to));
    assertNothingRan(fake, m);
  });
}

// A half Discard is worse than a whole one: a write that started goes to its end, once.
for (const way of WAYS) {
  for (const drawn of [true, false]) {
    test(`AC21 a held write, ${drawn ? "drawn again" : "no new render"}, ${titleOf(way)}: not stopped and not started twice, one U1 and one W1, the lock free`, async () => {
      const step = deferred();
      const { fake, m } = scene({ write: (args) => (isU1(args) ? step.promise : null) });
      await settleIn(m, way.from);
      const card = await openCard(m, way.from);
      pressYes(m, card);
      await until(() => fake.writes().length === 1, "the held U1");
      change(m, card, way);
      if (drawn) {
        m.render();
        await arrive(m, way.to);
      }
      pressYes(m, card);
      await settle();
      assert.deepEqual(argsOf(fake.writes()), [U1], "the second press starts nothing");
      assert.notEqual(m.lock.running, null, "the write still holds the lock");
      step.resolve({ code: 0, stdout: "", stderr: "" });
      await until(() => fake.writes().length >= 2, "W1 after the release");
      await settle();
      assertNoCard(m, await arrive(m, way.to));
      pressYes(m, card);
      await settle();
      assert.deepEqual(argsOf(fake.writes()), [U1, W1]);
      assert.deepEqual(fake.trashed, []);
      assert.equal(m.lock.busy, null, "the lock is free");
    });
  }
}

// ---- A result panel is not a card ----

const FAILED = { code: 1, stdout: "", stderr: "fatal: the step failed\n" };

// Drawn once: in the band in two columns, between the head and the list in one column.
function assertPanel(tree, place) {
  assert.equal(countId(tree, "changes-result"), 1, "one changes-result");
  assert.ok(texts(findById(tree, "changes-result")).join("\n").includes("Discard failed"));
  assert.equal(holds(tree, "changes-ide-band", "changes-result"), place.two, `at ${place.name} the panel is ${place.two ? "" : "not "}in the band`);
  if (place.two) return;
  assert.equal(findById(tree, "changes-ide-band"), null, "no band in one column");
  const order = walk(tree).map((n) => n.nodeId);
  assert.ok(order.indexOf("changes-head") < order.indexOf("changes-result") && order.indexOf("changes-result") < order.indexOf("changes-list"),
    "the panel is between changes-head and changes-list");
}

for (const way of WAYS) {
  test(`AC21 a result panel open, ${titleOf(way)}: it is still drawn, in the place of the new layout, and nothing runs`, async () => {
    const { fake, m } = scene({ write: (args) => (isU1(args) ? FAILED : null) });
    await settleIn(m, way.from);
    const card = await openCard(m, way.from);
    pressYes(m, card);
    await until(() => findById(m.render(), "changes-result"), "the panel");
    await settle();
    const shown = m.render();
    assertPanel(shown, way.from);
    change(m, shown, way);
    assert.equal(countId(m.render(), "changes-result"), 1, "the first render of the new layout keeps the panel");
    assertPanel(await arrive(m, way.to), way.to);
    pressYes(m, card);
    await settle();
    assertPanel(m.render(), way.to);
    assert.deepEqual(argsOf(fake.writes()), [U1], "only the step that failed");
    assert.deepEqual(fake.trashed, []);
    assert.equal(m.lock.busy, null, "the lock is free");
  });
}
