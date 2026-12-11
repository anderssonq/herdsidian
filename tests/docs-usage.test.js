// Disclosure text for Kiro, Grok and the context window (AC 36, 37).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const README = read("README.md");
const RECIPE = read("RECIPE.md");

// A list item: from its first line to the next line that starts another item or a blank line.
const item = (text, start) => {
  const i = text.search(start);
  assert.ok(i >= 0, `no item matches ${start}`);
  const rest = text.slice(i);
  const end = rest.slice(1).search(/\n(?:- |\n)/);
  return end < 0 ? rest : rest.slice(0, end + 1);
};

const usageItems = () => ({
  "README.md": item(README, /^- \*\*Usage\*\*/m),
  "RECIPE.md": item(RECIPE, /^- Disclosure: `herdsidian-status`/m),
});
const contextItems = () => ({
  "README.md": item(README, /^- \*\*Context window\*\*/m),
  "RECIPE.md": item(RECIPE, /^- Disclosure: `guide-agents`/m),
});

test("AC36: the Usage disclosure names Kiro, Grok and both new paths", () => {
  for (const [name, text] of Object.entries(usageItems())) {
    for (const needle of ["Kiro", "Grok", "sessions/cli", "herdsidian/grok", "/bin/sh"]) {
      assert.ok(text.includes(needle), `${name}: ${needle}`);
    }
    assert.match(text, /KIRO_HOME/, name);
    assert.match(text, /read-only/i, name);
  }
});

test("AC36: the only network host is the Anthropic usage URL", () => {
  for (const [name, text] of Object.entries(usageItems())) {
    const hosts = [...text.matchAll(/https?:\/\/([^/\s`)]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(hosts)], ["api.anthropic.com"], name);
    assert.ok(text.includes("https://api.anthropic.com/api/oauth/usage"), name);
    assert.match(text, /no (new )?network host/i, name);
    assert.match(text, /token is (read and sent[^.]*; )?(never|the mod never)/i, name);
  }
});

test("1.13 N3: the herdsidian-status disclosure names the setting by its new label", () => {
  const text = usageItems()["RECIPE.md"];
  assert.ok(text.includes("Usage in the sidebar footer"), "the new label");
  assert.ok(!text.includes("Usage in the status bar"), "not the old label");
});

test("1.13 N3: the herdsidian-tabs disclosure says it rewrites the layout file once on update, in place, and never with layout.set", () => {
  const text = item(RECIPE, /^- Disclosure: `herdsidian-tabs`/m);
  assert.ok(text.includes("layouts/"), "names the layout file folder");
  assert.match(text, /rewrit/i, "rewrites");
  assert.match(text, /once/i);
  assert.match(text, /updat/i);
  assert.match(text, /field/i, "only the fields the release changes");
  assert.ok(text.includes("layout.set"), "says it never runs layout.set");
  assert.ok(text.includes(".state"), "says it never touches .state");
  assert.match(text, /gutter/i, "still names the gutter write");
});

test("AC36: the guide-agents disclosure names the four session reads", () => {
  for (const [name, text] of Object.entries(contextItems())) {
    for (const needle of ["Claude", "Codex", "Kiro", "Grok", "~/.claude/projects",
      "~/.codex/sessions", "sessions/cli", "herdsidian/grok", "256 KiB"]) {
      assert.ok(text.includes(needle), `${name}: ${needle}`);
    }
  }
});

test("AC36: the README has the Grok install block and the never-edits rule", () => {
  assert.ok(README.includes("[ui.status_line]"));
  assert.ok(README.includes('type = "command"'));
  assert.ok(README.includes("scripts/grok-status-line.sh"));
  assert.match(README, /never edits `~\/\.grok\/config\.toml`/);
  assert.match(README, /replaces[^.]*status/i);
});

test("AC36: README and RECIPE cover the five CLIs", () => {
  assert.doesNotMatch(README, /Only Claude Code, Codex and opencode are covered/);
  assert.match(README, /Claude Code, Codex, opencode, Kiro and Grok/);
  assert.ok(RECIPE.includes("lib/agent-files.js"));
  assert.ok(RECIPE.includes("contextInSidebar"));
});

test("AC37: usage.js header comment lists every program and path", () => {
  const src = read("mods/herdsidian-status/usage.js");
  const header = src.split("\n").slice(0, 12).filter((l) => l.startsWith("//")).join("\n");
  for (const needle of ["/bin/sh", "find", "stat", "sessions/cli", "KIRO_HOME",
    "herdsidian/grok", "/usr/bin/security", "/usr/bin/curl", "opencode"]) {
    assert.ok(header.includes(needle), `header: ${needle}`);
  }
});

// ---- 1.13.0 docs (N3) ----

const section = (text, from, to) => {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `no ${from}`);
  const end = text.indexOf(to, start + from.length);
  return text.slice(start, end < 0 ? undefined : end);
};
const changelogEntry = (text) => section(text, "## 1.13.0", "\n## 1.12.0");

test("1.13 N3: the README Usage item names the setting by its new label", () => {
  const text = usageItems()["README.md"];
  assert.ok(text.includes("Usage in the sidebar footer"), "the new label");
  assert.ok(!text.includes("Usage in the status bar"), "not the old label");
});

test("1.13 N3: the README Install says an update copies the mods and the mod migrates the layout file once", () => {
  const install = section(README, "## Install", "\n## Keys");
  assert.match(install, /updat/i);
  assert.match(install, /migrat/i, "the mod migrates the layout file");
  assert.match(install, /once/i);
  assert.match(install, /(do not|don't|never|not)[^.\n]*cop[^.\n]*layout|instead of copying/i, "no copy of the layout over yours");
});

test("1.13 N3: the README Install says a new install copies the layout, and the check loop lists the eight mods", () => {
  const install = section(README, "## Install", "\n## Keys");
  assert.match(install, /new install/i);
  assert.ok(install.includes("layouts/herdsidian.json"));
  const loop = install.match(/for m in ([^;]+);[^\n]*herdr-app check/);
  assert.ok(loop, "the herdr-app check loop");
  const listed = loop[1].trim().split(/\s+/);
  for (const mod of ["herdsidian", "herdsidian-chrome", "guide-spaces", "guide-agents", "herdsidian-tabs", "herdsidian-pane", "herdsidian-status", "herdsidian-toast"]) {
    assert.ok(listed.includes(mod), mod);
  }
  assert.ok(!/status bar/i.test(install), "no status bar wording in Install");
});

test("1.13 N3: CHANGELOG.md has a 1.13.0 entry, the herdsidian mod copy matches it, and RELEASES has 1.13.0 right before 1.12.0", async () => {
  const entry = changelogEntry(read("CHANGELOG.md"));
  assert.ok(entry.trim().split("\n").length > 2, "a non-empty entry");
  assert.equal(changelogEntry(read("mods/herdsidian/CHANGELOG.md")), entry);
  // A later release goes in front of 1.13.0, so the test pins its place in the list and not its position at the top.
  const { RELEASES } = await import("../lib/release.js");
  const i = RELEASES.indexOf("1.13.0");
  assert.ok(i >= 0, "1.13.0 is in RELEASES");
  assert.equal(RELEASES[i + 1], "1.12.0");
});
