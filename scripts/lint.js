// Checks the package before a release: JavaScript syntax, valid JSON, theme files
// in Herdr's format, keys pointing at mods that exist, and no personal paths.
import { lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const errors = [];
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if ([".git", "node_modules", ".kit-backup", ".spec", "_to_delete"].includes(n)) return [];
  // Local agent settings, never published: only a real top-level folder is skipped (not a file, not a link).
  if (p === join(root, ".claude") && lstatSync(p).isDirectory()) return [];
  return statSync(p).isDirectory() ? files(p) : [p];
});
const all = files(root).filter((p) => !p.endsWith("jsconfig.json"));
const fail = (p, msg) => errors.push(`${relative(root, p)}: ${msg}`);

for (const p of all.filter((p) => p.endsWith(".js"))) {
  try { execFileSync(process.execPath, ["--check", p], { stdio: "pipe" }); }
  catch (e) { fail(p, String(e.stderr).trim()); }
}

const json = {};
for (const p of all.filter((p) => p.endsWith(".json"))) {
  try { json[relative(root, p)] = JSON.parse(readFileSync(p, "utf8")); }
  catch (e) { fail(p, `invalid JSON: ${e.message}`); }
}

// Theme files: #rrggbb only (Herdr refuses alpha there) and 16 ANSI colors.
const hex = /^#[0-9a-f]{6}$/i;
for (const [p, t] of Object.entries(json).filter(([p]) => p.startsWith("themes/"))) {
  for (const k of ["background", "foreground", "selection"]) if (!hex.test(t[k] ?? "")) fail(p, `${k} must be #rrggbb`);
  if (!Array.isArray(t.ansi) || t.ansi.length !== 16 || !t.ansi.every((c) => hex.test(c))) fail(p, "ansi must be 16 #rrggbb colors");
  for (const [k, c] of Object.entries(t.colors ?? {})) if (!hex.test(c)) fail(p, `colors.${k} must be #rrggbb`);
}

// Mods named by the layout and the keys exist here or ship with Herdr.
const shipped = ["workspace-chrome", "files", "changes", "picker"];
const ours = readdirSync(join(root, "mods"));
const mods = new Set();
const walk = (n, p) => {
  if (n?.content?.mod) mods.add(n.content.mod);
  if (n?.content?.pane?.header?.content?.mod) mods.add(n.content.pane.header.content.mod);
  (n?.children ?? []).forEach((c) => walk(c, p));
  if (n?.floating != null && !Array.isArray(n.floating)) fail(p, `${n.id ?? "a node"}: floating must be an array`);
  else (n?.floating ?? []).forEach((c) => walk(c, p));
};
for (const [p, l] of Object.entries(json).filter(([p]) => p.startsWith("layouts/"))) {
  walk(l, join(root, p));
  if (l.theme && !json[`themes/${l.theme}.json`]) fail(p, `theme ${l.theme} has no themes/${l.theme}.json`);
}
for (const actions of Object.values(json["keys.json"] ?? {})) for (const a of Object.values(actions)) {
  const m = /^([a-z0-9-]+)\.[a-z0-9-]+$/.exec(a);
  if (m && !["space", "agent", "tab", "pane", "layout", "app", "terminal", "window"].includes(m[1])) mods.add(m[1]);
}
// `mod.open:<name>` opens a mod overlay: the mod must exist here or ship with Herdr.
for (const [section, actions] of Object.entries(json["keys.json"] ?? {})) for (const [key, a] of Object.entries(actions)) {
  const m = /^mod\.open:(.+)$/.exec(a);
  if (m && !ours.includes(m[1]) && !shipped.includes(m[1])) errors.push(`keys.json: ${section} ${key}: mod.open:${m[1]} names a mod that is not in mods/ nor shipped by Herdr`);
}
for (const m of mods) if (!ours.includes(m) && !shipped.includes(m)) errors.push(`mod ${m} is used but not in mods/ nor shipped by Herdr`);

// Shared copies (ADR-0001): every mods/*/<name>.js equals lib/<name>.js, and a mod that
// imports ./<name>.js has the file. .kit-backup/ and .spec/ are skipped.
const modFiles = all.filter((p) => relative(root, p).startsWith("mods/"));
for (const name of ["tokens", "ui", "layout", "keys", "settings", "sidebar", "blocked", "agent-files", "archive", "agent-session", "glass", "release", "layout-migrate"]) {
  const canonicalPath = join(root, `lib/${name}.js`);
  let canonical = null;
  try { canonical = readFileSync(canonicalPath, "utf8"); }
  catch { fail(canonicalPath, "missing (the canonical copy)"); }
  for (const p of modFiles.filter((p) => p.endsWith(`/${name}.js`))) {
    if (canonical !== null && readFileSync(p, "utf8") !== canonical) fail(p, `differs from lib/${name}.js (copy it with cp)`);
  }
  const imports = new RegExp(`from\\s+["']\\./${name}\\.js["']`);
  for (const p of modFiles.filter((p) => p.endsWith(".js"))) {
    if (imports.test(readFileSync(p, "utf8")) && !modFiles.includes(join(p, "..", `${name}.js`))) {
      fail(p, `imports ./${name}.js but the mod has no ${name}.js`);
    }
  }
}

// Status shapes: every mods/*/status/<name>.svg equals lib/status/<name>, and a mod whose own code calls
// statusMark( or needsPill( (not its ui.js copy) has all of lib/status/.
const statusDir = join(root, "lib/status");
const shapes = readdirSync(statusDir).filter((n) => n.endsWith(".svg"));
const textOf = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
for (const p of modFiles.filter((p) => /\/status\/[^/]+\.svg$/.test(p))) {
  const name = p.split("/").pop();
  if (!shapes.includes(name)) fail(p, "is not a shape of lib/status/");
  else if (readFileSync(p, "utf8") !== readFileSync(join(statusDir, name), "utf8")) fail(p, `differs from lib/status/${name} (copy it with cp)`);
}
for (const mod of ours) {
  const drawing = modFiles.some((p) => relative(root, p).startsWith(`mods/${mod}/`) && p.endsWith(".js") && !p.endsWith("/ui.js") && /\b(?:statusMark|needsPill)\(/.test(readFileSync(p, "utf8")));
  if (!drawing) continue;
  for (const name of shapes) if (!modFiles.includes(join(root, `mods/${mod}/status/${name}`))) fail(join(root, `mods/${mod}`), `calls statusMark( or needsPill( but has no status/${name} (copy lib/status/ with cp)`);
}

// The right sidebar header and the chrome mod draw the same dot texture; the two ring/ folders hold the same files.
{
  const [a, b] = ["herdsidian-chrome", "herdsidian"].map((m) => join(root, `mods/${m}/header-dots.svg`));
  if (textOf(a) !== textOf(b)) fail(b, "differs from mods/herdsidian-chrome/header-dots.svg (copy it with cp)");
  const [dirA, dirB] = ["guide-agents", "herdsidian-status"].map((m) => join(root, `mods/${m}/ring`));
  const list = (dir) => { try { return readdirSync(dir); } catch { return []; } };
  for (const name of new Set([...list(dirA), ...list(dirB)])) {
    if (!list(dirB).includes(name)) fail(join(dirB, name), "missing (the ring/ folders must list the same files, copy with cp -R)");
    else if (!list(dirA).includes(name)) fail(join(dirB, name), "not in mods/guide-agents/ring/ (the ring/ folders must list the same files)");
    else if (textOf(join(dirA, name)) !== textOf(join(dirB, name))) fail(join(dirB, name), `differs from mods/guide-agents/ring/${name} (copy it with cp)`);
  }
}

// The two mods that use the release gate and window each ship their own release.js copy.
for (const mod of ["herdsidian", "herdsidian-tabs"]) {
  if (!modFiles.includes(join(root, `mods/${mod}/release.js`))) fail(join(root, `mods/${mod}/release.js`), "missing (copy lib/release.js with cp)");
}

// Changelog (own regex, not changelog.js): root CHANGELOG.md has `## x.y.z` headings (optional
// ` - YYYY-MM-DD`), strictly descending, equal to RELEASES of lib/release.js; the mod copy is byte-identical.
{
  const changelogPath = join(root, "CHANGELOG.md");
  let text = null;
  try { text = readFileSync(changelogPath, "utf8"); }
  catch { fail(changelogPath, "missing"); }
  if (text !== null) {
    const heading = /^## (\d+)\.(\d+)\.(\d+)(?: - \d{4}-\d{2}-\d{2})?\s*$/;
    const versions = [];
    for (const line of text.split("\n").filter((l) => l.startsWith("## "))) {
      const m = heading.exec(line);
      if (m) versions.push(m.slice(1, 4).map(Number));
      else fail(changelogPath, `heading must be "## x.y.z" (optionally followed by " - YYYY-MM-DD"), got "${line}"`);
    }
    const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    if (versions.some((v, i) => i > 0 && cmp(versions[i - 1], v) <= 0)) fail(changelogPath, "versions must go down (newest first, no repeats)");
    let releases = null;
    try { ({ RELEASES: releases } = await import(join(root, "lib/release.js"))); }
    catch (e) { fail(join(root, "lib/release.js"), `cannot be imported: ${e.message}`); }
    if (releases) {
      const found = versions.map((v) => v.join("."));
      if (found.join(",") !== releases.join(",")) fail(changelogPath, `headings [${found.join(", ")}] differ from RELEASES [${releases.join(", ")}] in lib/release.js`);
    }
  }
  const copyPath = join(root, "mods/herdsidian/CHANGELOG.md");
  let copy = null;
  try { copy = readFileSync(copyPath, "utf8"); } catch {}
  if (text !== null && copy !== text) fail(copyPath, "differs from CHANGELOG.md (copy it with cp), or is missing");
}

// Colors in mods come from the theme: no hex literal, no alpha glued to a color string.
// The one exception is the space avatar palette (MARK), in guide-spaces/main.js.
const avatarHex = new Set([
  "#22a99a", "#e3814f", "#5b8def", "#8b7cf6", "#3fae6a", "#d9649a", // MARK
]);
// tokens.js still holds hex literals (markLetter's black and white); ui.js and layout.js copies are scanned like any mod file.
const shared = (p) => p.endsWith("/tokens.js");
for (const p of modFiles.filter((p) => p.endsWith(".js") && !shared(p))) {
  const allowed = relative(root, p) === "mods/guide-spaces/main.js" ? avatarHex : new Set();
  readFileSync(p, "utf8").split("\n").forEach((line, i) => {
    for (const lit of line.match(/#[0-9a-f]{6}(?:[0-9a-f]{2})?(?![0-9a-f])/gi) ?? []) {
      if (!allowed.has(lit.toLowerCase())) fail(p, `line ${i + 1}: hex literal ${lit} (derive it from theme() / tokens.js)`);
    }
    for (const lit of line.match(/#[0-9a-f]{3,4}(?![0-9a-f])/gi) ?? []) {
      fail(p, `line ${i + 1}: short hex literal ${lit} (derive it from theme() / tokens.js)`);
    }
    // `+ "26"`, `${c}26` anywhere in a template, and `.concat("26")`.
    if (/\+\s*["'][0-9a-f]{2}["']|\}[0-9a-f]{2}(?![0-9a-z_])|\.concat\(\s*["'][0-9a-f]{2}["']/i.test(line)) {
      fail(p, `line ${i + 1}: alpha glued to a color string (use alpha() from tokens.js)`);
    }
  });
}

// Guards on the mod sources. Each reports file and line.
// 1. herdr's `window` import shadows the gpui global (F2): paint_path must go through globalThis.
// 2. Notes never submits to an agent: it pastes only (AC27), so no send/keys/Enter/task calls.
// 3. The pure files stay testable under node: no herdr, gpui-kit or gpui-base import.
// 4. Deletes go to the Trash through the host (AC49): no rm, rmdir or unlink in mods/herdsidian.
// 5. No call to a global Herdr's QuickJS lacks (a live migration threw on structuredClone). Comments are skipped.
// The no-submit rule (2) also covers palette-main.js, palette.js, palette-view.js and send.js.
const pure = new Set(["notes", "context", "graph", "palette", "send", "actions", "refs", "files-tree", "note-order", "changes", "fold", "theme-pick", "sidebar", "diff-pane", "git-log", "git-lanes", "git-model", "git-actions", "git-run", "glass", "release", "changelog", "welcome", "note-images", "image-resolve", "image-size", "changes-actions", "changes-gate", "git-lock", "changes-ide", "worktrees", "diff-select", "changes-images", "image-check"].map((n) => `mods/herdsidian/${n}.js`));
// Pure files of other mods (checked: none imports herdr, gpui-kit or gpui-base).
for (const p of ["mods/herdsidian-status/usage-status.js", "mods/guide-agents/blocked.js", "mods/herdsidian-status/agent-files.js", "mods/guide-agents/agent-files.js", "mods/herdsidian-status/usage-month.js", "mods/guide-agents/agent-context.js", "mods/guide-spaces/archive.js", "mods/guide-agents/archive.js", "mods/herdsidian/archive.js", "mods/herdsidian/diff.js", "mods/guide-agents/agent-session.js", "mods/herdsidian-tabs/release.js", "mods/herdsidian-tabs/layout-migrate.js", "mods/guide-agents/rails.js"]) pure.add(p);
const hostImport = /\bfrom\s*["'](herdr|gpui-kit|gpui-base)["']|\bimport\s*["'](herdr|gpui-kit|gpui-base)["']/;
const paintPath = /(?<!globalThis\.)\bwindow\.paint_path/;
const submitCall = /terminal\.(send|keys)\b|hc\(\s*\[\s*["'](send|keys)["']|["']enter["']|\btask\s*:/;
const destructive = /\b(?:exec\(|run\((?:\s*\w+\s*,)?)\s*["'`](?:[\w./-]*\/)?(rm|rmdir|unlink)["'`]|["'`][^"'`\n]*\brm -/;
// The one delete: image-io.js removes a cache copy with exactly this call, fixed arguments, one path (rm -f -- <path>).
const cacheDelete = /exec\("\/bin\/rm", \["-f", "--", [A-Za-z_$][\w$]*\]\)/;
const fsPromises = /\b(?:from|import|require\()\s*\(?\s*["'`](?:node:)?fs\/promises["'`]/;
const findDelete = /["'`](?:[^"'`\n]*\s)?-delete\b/; // the find flag, not a name like "confirm-delete"
const quickjsMissing = /(?<![\w$])(structuredClone)\s*\(/g;
for (const p of modFiles.filter((p) => p.endsWith(".js"))) {
  const inNotes = /^mods\/herdsidian\/[^/]+\.js$/.test(relative(root, p));
  const ioFile = relative(root, p) === "mods/herdsidian/image-io.js";
  let deletes = 0;
  readFileSync(p, "utf8").split("\n").forEach((line, i) => {
    if (paintPath.test(line)) {
      fail(p, `line ${i + 1}: use globalThis.window.paint_path (herdr's window import shadows the gpui global, F2)`);
    }
    if (pure.has(relative(root, p)) && hostImport.test(line)) fail(p, `line ${i + 1}: pure file must not import herdr, gpui-kit or gpui-base`);
    if (inNotes && submitCall.test(line)) fail(p, `line ${i + 1}: Send to agent must paste, never submit (AC27)`);
    if (inNotes) {
      const exempt = ioFile && cacheDelete.test(line) && !destructive.test(line.replace(cacheDelete, ""));
      if (exempt && ++deletes > 1) fail(p, `line ${i + 1}: image-io.js: one delete call only`);
      else if (!exempt && destructive.test(line)) fail(p, `line ${i + 1}: no rm, rmdir or unlink: deletes go to the Trash through the host (AC49)`);
      if (findDelete.test(line)) fail(p, `line ${i + 1}: no find -delete: cache deletes go through the one rm call in image-io.js`);
    }
    if (fsPromises.test(line)) fail(p, `line ${i + 1}: no fs/promises: it follows links on unlink (use the host exec)`);
    if (inNotes && /\btext_color\(\s*t\.dim\b/.test(line)) fail(p, `line ${i + 1}: dim is never a text color: use muted or foreground (ADR-0001)`);
    const code = line.replace(/^\s*(\/\/|\*|\/\*).*$/, "").replace(/\s\/\/.*$/, "");
    for (const m of code.matchAll(quickjsMissing)) fail(p, `line ${i + 1}: ${m[1]} is not in Herdr's QuickJS (use a JSON copy)`);
  });
}

// Corner radii: a .rounded(<n>) literal other than 6, 8, 14 only warns (RADIUS.x and non-literals pass).
const warnings = [];
for (const p of modFiles.filter((p) => p.endsWith(".js"))) {
  readFileSync(p, "utf8").split("\n").forEach((line, i) => {
    for (const m of line.matchAll(/\.rounded\(\s*(\d+(?:\.\d+)?)\s*\)/g)) {
      if (![6, 8, 14].includes(Number(m[1]))) warnings.push(`warn: ${relative(root, p)}:${i + 1}: rounded(${m[1]}) — use RADIUS.control|card|overlay`);
    }
  });
}
if (warnings.length) console.log(warnings.join("\n"));

// Nothing personal in what gets shared.
for (const p of all.filter((p) => /\.(js|json|md)$/.test(p) || p === join(root, ".claude"))) {
  if (/\/Users\/|\/home\/[a-z]/.test(readFileSync(p, "utf8"))) fail(p, "contains an absolute home path");
}

if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log(`lint ok: ${all.length} files`);
