// The test kit of the Changes actions (Stage, Unstage, Discard): a fake git over a file table, both tabs on one host
// built the way main.js builds it, and real-git helpers on temp repos. It has no assertion and no product logic: it
// never computes a class, a reason or a step. Import it before any mod: it loads git-kit.js, which sets the stubs.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, readlinkSync, lstatSync, renameSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import * as gitKit from "./git-kit.js";

export const { state, settle, findById, walk, texts, has, deferred, focusRepo, fakeOps, themeOf, fakeRepo, fakeFiles, fakeCx, during,
  reset, world, spaces, call, rowsOf, element } = gitKit;

// A theme with every key (gitTokens needs ansi3 to ansi6).
export const FULL = themeOf("carbon");

const { ChangesWatch, ChangesTab } = await import("../../mods/herdsidian/changes-view.js");
const { FilesTab } = await import("../../mods/herdsidian/files-view.js");
const { TextMenus } = await import("../../mods/herdsidian/text-menu-main.js");

// New or changed modules load here, each in its own try: a missing one fails the test that mounts, not the file.
let gitView = null, gitViewError = null, lockModule = null, lockError = null;
try { gitView = await import("../../mods/herdsidian/git-view.js"); } catch (e) { gitViewError = e; }
try { lockModule = await import("../../mods/herdsidian/git-lock.js"); } catch (e) { lockError = e; }

// ---- The fake git over a file table ----

const NUL = "\0";
// The plan's existence check (Decision 5); vault-io's trashItem runs the same script.
export const EXISTS_SCRIPT = '[ -e "$1" ] || [ -L "$1" ]';
// The HEAD commit fakeChanges answers unless the spec gives `head` (null: no commit yet).
export const HEAD = "1".repeat(40);

const val = (value, ...args) => (typeof value === "function" ? value(...args) : value);
const done = (stdout = "", stderr = "", code = 0) => ({ stdout, stderr, code });
const list = (kinds) => (Array.isArray(kinds) ? kinds : kinds === undefined || kinds === null ? [] : [kinds]);
const basename = (cmd) => String(cmd).split("/").pop();

// A 40-hex object id for a token: a token that is already one is kept, any other is hashed. Tests change the token
// to change the blob or the work-tree hash; they never need to know the hex.
export const hashOf = (token) => (/^[0-9a-f]{40}$/.test(String(token)) ? String(token) : createHash("sha1").update(String(token)).digest("hex"));

// The git sub-command: the first word after the leading options; -C, -c and the options that take the next word skip it.
const WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix", "--config-env"]);
function subOf(args) {
  for (let i = 0; i < args.length; i++) {
    if (WITH_VALUE.has(args[i])) { i++; continue; }
    if (args[i].startsWith("-")) continue;
    return args[i];
  }
  return null;
}

const isExists = (cmd, args) => basename(cmd) === "sh" && args[0] === "-c" && args[1] === EXISTS_SCRIPT;
const isTrash = (cmd) => basename(cmd) === "trash";

// The kind of a call, as named in count(), `fail` and `reject`: "status" "status2" "numstat" "patch" "dirs" "top" "hash"
// "add" "restore" "rm" "exists" "sh" "trash", another git sub-command, or the command's name.
function kindOf(cmd, args) {
  if (isTrash(cmd)) return "trash";
  if (isExists(cmd, args)) return "exists";
  if (basename(cmd) !== "git") return basename(cmd);
  const sub = subOf(args);
  if (sub === "status") return args.includes("--porcelain=v2") ? "status2" : "status";
  if (sub === "rev-parse") return args.includes("--absolute-git-dir") ? "dirs" : "top";
  if (sub === "diff") return args.includes("--numstat") ? "numstat" : "patch";
  if (sub === "hash-object") return "hash";
  return sub ?? "git";
}

const WRITE_SUBS = new Set(["add", "restore", "rm"]);
const CONFLICTS = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
const dot = (xy) => xy.replace(/ /g, ".");

// One v2 record (or two, for a rename or copy) of a table entry, printed from what the entry says.
function v2Records(path, e) {
  const xy = e.xy, mode = e.mode ?? "100644", head = e.headMode ?? "100644", work = e.worktreeMode ?? "100644";
  const hH = hashOf(e.headBlob ?? `${path}:head`), hI = hashOf(e.indexBlob ?? `${path}:index`), sub = e.sub ?? "N...";
  if (xy === "??") return [`? ${path}`];
  if (xy === "!!") return [`! ${path}`];
  if (CONFLICTS.has(xy)) return [`u ${dot(xy)} ${sub} ${head} ${mode} ${mode} ${work} ${hH} ${hI} ${hI} ${path}`];
  if (e.from) {
    const letter = /[RC]/.test(xy[0]) ? xy[0] : /[RC]/.test(xy[1]) ? xy[1] : "R";
    return [`2 ${dot(xy)} ${sub} ${head} ${mode} ${work} ${hH} ${hI} ${letter}${e.score ?? 100} ${path}`, e.from];
  }
  return [`1 ${dot(xy)} ${sub} ${head} ${mode} ${work} ${hH} ${hI} ${path}`];
}

// `status --porcelain=v2 --branch --show-stash -z`: git-kit's header lines, then the table's listed entries in order.
function status2Of(s, table) {
  const records = [`# branch.oid ${s.head ?? "(initial)"}`, `# branch.head ${s.branch ?? "(detached)"}`];
  if (s.upstream) records.push(`# branch.upstream ${s.upstream.short ?? `${s.upstream.remote}/${s.branch}`}`);
  if (s.upstream && s.ahead !== null) records.push(`# branch.ab +${s.ahead ?? 0} -${s.behind ?? 0}`);
  if (s.stash) records.push("# stash 1");
  for (const [path, e] of Object.entries(table)) if (e.xy) records.push(...v2Records(path, e));
  return records.map((r) => r + NUL).join("");
}

// A git and a disk that answer from a file table, on top of git-kit's fakeRepo.
// spec: fakeRepo's spec (root, gitDir, head, branch, upstream, on, fail, reject, write, focus, …) plus
// - table: { [path]: { xy, from, mode, indexBlob, disk, add, del, headMode, worktreeMode, headBlob, sub, score } }. An entry
//   with `xy` listed shows in both status reads, in table order; an entry with no `xy` (null) is a file on disk that git
//   does not list (a clean file, or the `from` of a rename that came back). `mode` is the index mode (default 100644).
//   `indexBlob` and `headBlob` are tokens printed as hashes (hashOf). `disk`: "absent", "other" (exists, not a readable
//   file), "unknown" (the existence check rejects and hash-object fails), or any other token: a file whose
//   `hash-object` prints hashOf(token). With no `disk` the token is `<path>:disk`. A path not in the table is absent.
// - trash(abs, opts): what the Trash command answers: a result, a thrown or rejected error, or a promise (deferred()).
//   Default: exit 0. After an exit 0 the entry's disk is "absent", so trashItem's "gone" check passes.
// - fail / reject also take "status2", "hash" and "exists" (git-kit's kinds go on to git-kit).
// The table, not `changed` or `unmerged`, is the list; spec.head defaults to HEAD.
// Every call is in `calls` as [cmd, args, opts]. writes(): the git calls whose sub-command is add, restore or rm.
// trashed: the Trash calls. Both are the same arrays across the test (read them after the steps).
// set(patch): merges { [path]: fields } into the table; a null value removes the path. repo: git-kit's fakeRepo answer.
export function fakeChanges(spec = {}) {
  const table = {};
  for (const [path, e] of Object.entries(spec.table ?? {})) table[path] = { ...e };
  const listed = () => Object.entries(table).filter(([, e]) => e.xy).map(([path, e]) => ({ path, xy: e.xy, from: e.from, add: e.add, del: e.del }));
  const { table: _table, trash: _trash, ...rest } = spec;
  const repo = fakeRepo({ head: HEAD, ...rest, changed: listed, unmerged: 0 });
  const live = repo.spec;
  const inner = state.exec;
  const calls = [], trashed = [];
  const hook = { trash: spec.trash };
  const rootOf = () => val(live.root);
  const relOf = (abs) => {
    const root = rootOf();
    return typeof abs === "string" && abs.startsWith(`${root}/`) ? abs.slice(root.length + 1) : null;
  };
  const diskOf = (rel) => {
    const e = rel === null ? undefined : table[rel];
    if (!e) return "absent";
    return e.disk ?? `${rel}:disk`;
  };
  state.exec = async (cmd, args, opts = {}) => {
    calls.push([cmd, args, opts]);
    if (isTrash(cmd)) {
      trashed.push([cmd, args, opts]);
      const abs = args.at(-1);
      const reply = typeof hook.trash === "function" ? await hook.trash(abs, opts) : hook.trash;
      const result = reply === undefined || reply === null ? done() : typeof reply === "string" ? done(reply) : { stdout: "", stderr: "", code: 0, ...reply };
      const rel = relOf(abs);
      if (result.code === 0 && rel !== null && table[rel]) table[rel] = { ...table[rel], disk: "absent" };
      return result;
    }
    const kind = kindOf(cmd, args);
    if (!["status2", "hash", "exists"].includes(kind)) return inner(cmd, args, opts);
    if (list(live.reject).includes(kind)) throw new Error(`fake ${kind} rejection: it did not run`);
    if (list(live.fail).includes(kind)) return done("", `fake ${kind} failure`, 128);
    if (kind === "status2") {
      const s = { ...Object.fromEntries(Object.keys(live).map((k) => [k, ["write", "fail", "reject"].includes(k) ? live[k] : val(live[k])])) };
      s.head = "head" in live ? val(live.head) : HEAD;
      if (s.upstream && s.ahead === undefined) s.ahead = 0;
      return done(status2Of(s, table));
    }
    if (kind === "hash") {
      const rel = args[args.indexOf("--") + 1];
      const disk = diskOf(table[rel] ? rel : null);
      if (["absent", "other", "unknown"].includes(disk)) return done("", `fatal: could not open '${rel}' for reading: No such file or directory`, 128);
      return done(`${hashOf(disk)}\n`);
    }
    const disk = diskOf(relOf(args.at(-1)));
    if (disk === "unknown") throw new Error("fake exists rejection: sh did not answer");
    return disk === "absent" ? done("", "", 1) : done();
  };
  return {
    calls, trashed, repo, table,
    writes: () => calls.filter(([cmd, args]) => basename(cmd) === "git" && WRITE_SUBS.has(subOf(args))),
    count: (kind) => calls.filter(([cmd, args]) => kindOf(cmd, args) === kind).length,
    set: (patch) => {
      for (const [path, fields] of Object.entries(patch)) {
        if (fields === null) delete table[path];
        else table[path] = { ...(table[path] ?? {}), ...fields };
      }
    },
    setRepo: (patch) => repo.set(patch),
    setTrash: (answer) => { hook.trash = answer; },
  };
}

// ---- Both tabs on one host ----

// What host.note() answers: main.js gives { path: "<vault>/<note>" | null, dirty }. mountBoth puts it back to no note.
let note = { path: null, dirty: false };
export const setNote = ({ path = null, dirty = false } = {}) => { note = { path, dirty }; };

const handlerOf = (node, name, button) => node?.calls.find(([n, a]) => n === name && (button === undefined || a[0] === button))?.[1].at(-1);

// The key event gpui gives: the chord, its last key and its modifiers.
function keyEvent(keystroke) {
  const parts = String(keystroke).split("-");
  const key = parts.at(-1), mods = new Set(parts.slice(0, -1));
  return { keystroke, key, modifiers: { control: mods.has("ctrl"), alt: mods.has("alt"), shift: mods.has("shift"), platform: mods.has("cmd"), function: mods.has("fn") } };
}

// The host as main.js builds it: lock and note, then the watch, the Files tab and the Git tab during init's cx, and the
// Changes tab after it (main.js makes it on its first render). The sidebar shows Changes on top and Git below, so both
// tabs are shown; a test moves the stores to hide one. host.textMenu goes to a real TextMenus over a small Notes stand-in
// whose tabBody() gives these tabs, so a popup request is routed as in the app (`menus`, `consume()`).
// Returns { changes, git, files, watch, host, lock, menus, cx, stops, selected, timers, handles, render(tab), click, hover,
// rightClick, key, leave, apply, consume }. Call fakeChanges (or fakeRepo) first: the watch reads at once.
export function mountBoth({ theme = FULL, vault = null } = {}) {
  if (gitViewError) throw gitViewError;
  if (lockError) throw lockError;
  note = { path: null, dirty: false };
  const cx = fakeCx(), selected = [], timers = [], handles = [], stops = { count: 0 };
  cx.timer.every = (ms, fn) => { timers.push([ms, fn]); };
  cx.sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 100)));
  cx.stop_propagation = () => { stops.count++; };
  cx.focus_handle = () => { const h = gitKit.focusHandle(); handles.push(h); return h; };
  state.shared["herdsidian.sidebar"] = { tab: "changes" };
  state.shared["herdsidian.sidebar-layout"] = { split: { top: "changes", below: "git" } };
  const holder = {};
  const lock = new lockModule.WriteLock();
  const view = { mode: "read", note: null, tabBody: (tab) => holder[tab] };
  const menus = new TextMenus(view);
  const host = { cx: null, selectTab: (next) => { selected.push(next); state.shared["herdsidian.sidebar"] = { tab: next }; return true; },
    files: () => holder.files, vault: () => vault, changes: () => holder.watch,
    textMenu: (event, c, model) => menus.open(event, c, model), lock, note: () => ({ ...note }) };
  during(cx, (scoped) => {
    host.cx = scoped;
    holder.watch = new ChangesWatch(host);
    holder.files = new FilesTab(host);
    holder.git = new gitView.GitTab(host);
  });
  holder.changes = new ChangesTab(host);
  view.filesTab = holder.files;
  const run = (fn) => during(cx, fn);
  const tabOf = (tab) => {
    if (!holder[tab] || tab === "watch") throw new Error(`no tab "${tab}"`);
    return holder[tab];
  };
  const render = (tab = "changes", t = theme) => run((c) => tabOf(tab).render(t, c));
  const click = (node, event = null) => {
    if (!node) throw new Error("click: no node");
    run((c) => node.onClick?.(event, c));
  };
  const hover = (node, on) => {
    const fn = handlerOf(node, "on_hover");
    if (!fn) throw new Error(`hover: no on_hover on ${node?.nodeId ?? "the node"}`);
    run((c) => fn(on, c));
  };
  const rightClick = (node, event = { button: "right", click_count: 1, position: { x: 0, y: 0 }, modifiers: {} }) => {
    const fn = handlerOf(node, "on_mouse_down", "right");
    if (!fn) throw new Error(`rightClick: no right-button on_mouse_down on ${node?.nodeId ?? "the node"}`);
    return run((c) => fn(event, c));
  };
  // A keystroke; true when a handler stopped its propagation. It goes to diff-view when one is drawn, else to the tab's root.
  const key = (tree, keystroke) => {
    const before = stops.count;
    const node = findById(tree, "diff-view") ?? findById(tree, "tab-changes") ?? findById(tree, "tab-git") ?? walk(tree).find((n) => handlerOf(n, "on_key_down"));
    run((c) => handlerOf(node, "on_key_down")?.(keyEvent(keystroke), c));
    return stops.count > before;
  };
  // main.js: another tab or the rail shows.
  const leave = (tab) => tabOf(tab).left();
  // Makes the watch read again and apply the answer (its onApply hook runs), then lets the started tasks end.
  const apply = async () => { run((c) => holder.watch.refresh(c)); await settle(); };
  // Notes' render step that runs a popup request.
  const consume = () => run((c) => menus.consume(c));
  return { changes: holder.changes, git: holder.git, files: holder.files, watch: holder.watch, host, lock, menus, cx, stops, selected,
    timers, handles, render, click, hover, rightClick, key, leave, apply, consume };
}

// ---- Real git on temp repos ----

// No user or system config, no inherited repo (a hook's GIT_DIR would write into the wrong repo), a fixed author.
const temps = [];
let home = null;
const scratch = (prefix) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  temps.push(dir);
  return dir;
};
// The isolated folder: HOME of every real git call and cwd of every exec, outside any repo, so a command with no -C fails.
const isolated = () => (home ??= scratch("herdsidian-actions-home-"));
const envOf = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  SSH_ASKPASS: undefined,
  GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ATTR_NOSYSTEM: "1",
  HOME: isolated(), XDG_CONFIG_HOME: isolated(),
  GIT_AUTHOR_NAME: "Test Author", GIT_AUTHOR_EMAIL: "author@example.com",
  GIT_COMMITTER_NAME: "Test Committer", GIT_COMMITTER_EMAIL: "committer@example.com" });

// Removes every temp folder this kit made. It also runs when the process exits.
export function cleanTemps() {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  home = null;
}
process.on("exit", cleanTemps);

// Setup and checks: plain git with `-C dir`; a non-zero exit throws. Returns stdout as text.
export const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args],
  { env: envOf(), cwd: isolated(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 24 });

// Writes a file under dir, its folders too. text: a string or bytes.
export const put = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };

// A new repo on main in a temp folder (its real path). files: { path: text } written first; commit: one commit of them.
export function tempRepo({ files = {}, commit = false } = {}) {
  const dir = scratch("herdsidian-actions-repo-");
  git(dir, "init", "-q", "-b", "main");
  for (const [path, text] of Object.entries(files)) put(dir, path, text);
  if (commit) { git(dir, "add", "-A"); git(dir, "commit", "-q", "--allow-empty", "-m", "base"); }
  return dir;
}

// Every work-tree file as bytes: { [path]: Buffer }, a link as { link: target }. Folders named .git are skipped.
export function filesOf(dir) {
  const out = {};
  const walkDir = (rel) => {
    for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
      if (entry.name === ".git") continue;
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) out[path] = { link: readlinkSync(join(dir, path)) };
      else if (entry.isDirectory()) walkDir(path);
      else out[path] = readFileSync(join(dir, path));
    }
  };
  walkDir("");
  return out;
}

// The index: one "mode hash stage\tpath" record per entry (`ls-files -s -z`).
export const indexOf = (dir) => git(dir, "ls-files", "-s", "-z").split(NUL).filter(Boolean);

// A Trash that moves the item into a temp folder and records the call: io.trash(abs) -> { ok, reason }, as trashItem.
// trash.calls: every abs asked. trash.moved: [{ abs, to }]. trash.bytes(abs): the last bytes it took for abs, or null.
// trash.fail: null (works), a reason (answers { ok: false, reason }, moves nothing) or an Error (throws it).
export function fakeTrash({ fail = null } = {}) {
  const folder = scratch("herdsidian-actions-trash-");
  const trash = async (abs) => {
    trash.calls.push(abs);
    if (trash.fail instanceof Error) throw trash.fail;
    if (trash.fail !== null) return { ok: false, reason: trash.fail };
    try { lstatSync(abs); } catch { return { ok: false, reason: "The item no longer exists" }; }
    const to = join(folder, String(trash.moved.length + 1));
    renameSync(abs, to);
    trash.moved.push({ abs, to });
    return { ok: true, reason: null };
  };
  trash.calls = []; trash.moved = []; trash.folder = folder; trash.fail = fail;
  trash.bytes = (abs) => { const m = trash.moved.findLast((x) => x.abs === abs); return m ? readFileSync(m.to) : null; };
  return trash;
}

// The io a gate gets, over the real git and the real disk: { exec, readTextFile, trash, calls, dir }.
// exec answers as Herdr does: { stdout, stderr, code } for any exit, a rejection when the command cannot run or runs
// past 30 s. Its cwd is the isolated folder (never dir), so a command must name its repo. A Trash command is refused:
// only `trash` (fakeTrash by default) takes files. readTextFile gives null for a missing file. calls: [cmd, args, opts].
export function realIo(dir, trash = fakeTrash()) {
  const calls = [];
  const exec = (cmd, args, opts = {}) => {
    calls.push([cmd, args, opts]);
    if (isTrash(cmd)) return Promise.reject(new Error("realIo: the real Trash is never called"));
    return new Promise((resolve, reject) => {
      execFile(cmd, args, { env: envOf(), cwd: isolated(), encoding: "utf8", timeout: 30000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (!error) return resolve({ stdout, stderr, code: 0 });
        if (typeof error.code === "number") return resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code: error.code });
        reject(error);
      });
    });
  };
  const readTextFile = async (path) => {
    try { return readFileSync(path, "utf8"); }
    catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return null; throw e; }
  };
  return { exec, readTextFile, trash, calls, dir };
}
