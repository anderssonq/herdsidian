// The changelog parser: Herdr's format in, plain entries out (AC27).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseChangelog, notesFor } from "../mods/herdsidian/changelog.js";
import { CHANGELOG_SAMPLE } from "./support/onboarding-kit.js";

const entries = () => parseChangelog(CHANGELOG_SAMPLE);
const entry = (version) => entries().find((e) => e.version === version);

test("parseChangelog keeps the five versions in file order and skips the malformed section", () => {
  assert.deepEqual(entries().map((e) => e.version), ["1.4.0", "1.3.0", "1.2.0", "1.1.0", "1.0.0"]);
});

test("every entry has exactly version, news, fixed and items", () => {
  for (const e of entries()) assert.deepEqual(Object.keys(e).sort(), ["fixed", "items", "news", "version"]);
});

test("a New bullet gives the headline without ** and with its period, and the detail", () => {
  assert.deepEqual(entry("1.4.0").news[0], { headline: "Hide the tabs you do not use.", detail: "Turn tabs off in the palette." });
  assert.deepEqual(entry("1.1.0").news, [{ headline: "Split the sidebar.", detail: "Right-click a tab." }]);
});

test("a New bullet with no bold part is the whole text as headline and an empty detail", () => {
  assert.deepEqual(entry("1.4.0").news[1], { headline: "A tour of the sidebar on first start.", detail: "" });
});

test("Fixed bullets are plain strings", () => {
  assert.equal(entry("1.4.0").fixed[0], "The rail keeps its width after a restart.");
  assert.deepEqual(entry("1.2.0").fixed, ["Notes keep their cursor."]);
});

test("an indented line continues the bullet, joined with one space", () => {
  assert.deepEqual(entry("1.4.0").fixed, ["The rail keeps its width after a restart.", "Long diff lines wrap inside the pane."]);
});

test("a bullet before any ### is a plain item", () => {
  assert.deepEqual(entry("1.2.0").items, ["A bullet that has no section."]);
  assert.deepEqual(entry("1.4.0").items, []);
});

test("a media line is skipped: nothing drawn, nothing kept", () => {
  const e = entry("1.3.0");
  assert.deepEqual(e.news, [{ headline: "A Git tab.", detail: "History, branches and a confirm card." }]);
  assert.deepEqual(e.fixed, []);
  assert.deepEqual(e.items, []);
  assert.ok(!JSON.stringify(entries()).includes("media/git.png"));
});

test("a malformed ## section is skipped and the next version is kept", () => {
  assert.ok(!JSON.stringify(entries()).includes("malformed"));
  assert.ok(entry("1.2.0"));
  assert.equal(entries().some((e) => e.version === "Known issues"), false);
});

test("the date suffix and the leading v are accepted and not part of the version", () => {
  assert.ok(entry("1.3.0"));
  assert.ok(entry("1.2.0"));
  assert.equal(entries().some((e) => /v|-|2026/.test(e.version)), false);
});

test("a heading with only a version and no entries gives empty lists", () => {
  assert.deepEqual(parseChangelog("## 2.0.0\n"), [{ version: "2.0.0", news: [], fixed: [], items: [] }]);
});

test("a bullet under another ### title is skipped", () => {
  const text = "## 2.0.0\n\n### Changed\n- Not shown.\n\n### Fixed\n- Shown.\n";
  assert.deepEqual(parseChangelog(text), [{ version: "2.0.0", news: [], fixed: ["Shown."], items: [] }]);
});

test("not a string gives an empty list and never throws", () => {
  for (const bad of [null, undefined, 7]) assert.deepEqual(parseChangelog(bad), []);
});

test("notesFor returns the asked entries, newest first, and leaves out missing versions", () => {
  const all = entries();
  assert.deepEqual(notesFor(all, ["1.4.0", "1.2.0"]).map((e) => e.version), ["1.4.0", "1.2.0"]);
  assert.deepEqual(notesFor(all, ["1.9.0", "1.3.0", "0.1.0"]).map((e) => e.version), ["1.3.0"]);
  assert.deepEqual(notesFor(all, []), []);
  assert.deepEqual(notesFor(all, ["9.9.9"]), []);
});

test("notesFor returns the parsed entries themselves", () => {
  const all = entries();
  assert.deepEqual(notesFor(all, ["1.1.0"])[0], all.find((e) => e.version === "1.1.0"));
});
