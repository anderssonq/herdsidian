// The shared kit of the Changes IDE tests (two columns in full width): hand-written layout trees, the full-width switch,
// the size event, the list's scroll handle and a mount over real git on a temp repo. It has no assertion and no product
// logic: it never computes a mode, a width rule or a color, and it imports no module of the feature. It imports
// changes-actions-kit.js first (that kit sets the stubs) and gives everything of it again.
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";
import { state, settle, during, mountBoth, focusRepo, realIo, findById } from "./changes-actions-kit.js";

export * from "./changes-actions-kit.js";

// The store key of the full-width record (the string main.js and sidebar.js use).
export const FULL_STORE = "herdsidian.sidebar-full";

// ---- Layout trees ----

// The three nodes `fullState` looks for. A shape check, not an assertion about a mode.
const NAMED = ["sidebar", "work", "herdsidian"];
function idsOf(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (typeof node.id === "string") out.push(node.id);
  for (const child of node.children ?? []) idsOf(child, out);
  return out;
}
export function checkShape(layout) {
  const ids = idsOf(layout);
  for (const name of NAMED) if (!ids.includes(name)) throw new Error(`layout fixture: no node "${name}"`);
  return layout;
}

// The root row as full-width-kit's fullLayout builds it: the columns `sidebar` and `work`, the block `herdsidian` (max 10000).
// `size` replaces the block's { px } ; `left` and `work` say whether each column is shown (a shown node has no `hidden` key).
function treeOf({ width = 380, size, left = true, work = true }) {
  const flag = (shown) => (shown ? {} : { hidden: true });
  return checkShape({
    id: "root",
    type: "row",
    children: [
      { id: "sidebar", type: "column", children: [{ id: "brand", type: "block" }], size: { px: 248 }, min: 44, max: 480, ...flag(left) },
      {
        id: "work",
        type: "column",
        children: [
          { id: "tabs", type: "block", content: { mod: "herdsidian-tabs" }, size: { px: 52 } },
          { id: "work-body", type: "row", children: [{ id: "main", type: "block" }] },
          { id: "status", type: "block", content: { mod: "herdsidian-status" }, size: { px: 28 } },
        ],
        ...flag(work),
      },
      { id: "herdsidian", type: "block", content: { mod: "herdsidian" }, size: size ?? { px: width }, min: 44, max: 10000 },
    ],
    divider: { width: 1 },
    titlebar: "none",
  });
}

// A layout with the sidebar as a column of `width` px and no record. Returns { layout, record: null }.
export function normalTree({ width = 380 } = {}) {
  return { layout: treeOf({ width }), record: null };
}

// A full-width layout: the work column hidden, the block sized by weight. Returns { layout, record }.
// "key": the left sidebar is hidden too, and the record is { width: 380, left: true, work: true }.
// "snap": the left sidebar stays shown, and the record is { width: 664, left: true, work: true }.
export function fullTree({ by = "key" } = {}) {
  if (by !== "key" && by !== "snap") throw new Error(`fullTree: by is "key" or "snap", not ${JSON.stringify(by)}`);
  const key = by === "key";
  return {
    layout: treeOf({ size: { weight: 1 }, left: !key, work: false }),
    record: { width: key ? 380 : 664, left: true, work: true },
  };
}

// ---- The switch ----

// Sets the layout and the record only. It renders nothing and sends no size event.
export function enter(by = "key") {
  const { layout, record } = fullTree({ by });
  state.layout = layout;
  state.shared[FULL_STORE] = record;
}
export function exit(width = 380) {
  const { layout } = normalTree({ width });
  state.layout = layout;
  delete state.shared[FULL_STORE];
}

// ---- The size event ----

const handlerOf = (node, name) => node?.calls.find(([n]) => n === name)?.[1].at(-1);

// The size event of `tab-changes` of a rendered tree, in window px (the zoom of the world is 1 unless a test set it).
export function size(m, tree, width, height = 800) {
  const node = findById(tree, "tab-changes");
  if (!node) throw new Error("size: no tab-changes in the tree");
  const fn = handlerOf(node, "on_size_change");
  if (!fn) throw new Error("size: tab-changes has no on_size_change handler");
  during(m.cx, (c) => fn({ width, height }, c));
}

// Full width, a render, the size event, a render, then the started tasks end. Returns the last tree.
export async function wide(m, { by = "key", width = 1200 } = {}) {
  enter(by);
  const first = m.render();
  size(m, first, width);
  const last = m.render();
  await settle();
  return last;
}

// ---- The list's scroll handle ----

// The calls the list handle recorded: [index] per scroll_to_item. The handle is `watch.handles.list`.
export function listScrolls(m) {
  const handle = m.watch?.handles?.list;
  if (!handle) throw new Error("listScrolls: the watch has no handles.list yet");
  if (!Array.isArray(handle.scrolls)) throw new Error("listScrolls: handles.list is not the recording handle of changes-kit.js");
  return handle.scrolls;
}

// ---- Real git ----

// Real git answers after a few ticks, not after one settle(): repeats `check` (a function returning a truthy value) with a
// settle() before each try, and returns its value. It throws when the tries run out. For a real-git mount only.
export async function until(check, what = "the condition", tries = 200) {
  for (let i = 0; i < tries; i++) {
    await settle();
    const value = check();
    if (value) return value;
  }
  throw new Error(`until: timed out waiting for ${what}`);
}

const inside = (path, base) => path === base || path.startsWith(base + sep);
const gitDirs = ["-C", "--git-dir", "--work-tree"];

// Mounts both tabs on a temp repo from tempRepo(): the focused pane is `dir`, exec runs `git` and `sh` for real with the
// clean environment of realIo (no GIT_* variables, no user or system config, an isolated HOME and cwd), and the file reads
// go to the real disk inside `dir`. Any other command (the Trash included) is recorded in `refused` and rejects.
// A git command that names a repo outside `dir` is refused too, and so is a shell script that names the Trash.
// Returns the mount plus { dir, refused, calls, outside, drained }: drained() waits until no command runs on three settles in a row
// (tests call `t.after(m.drained)`); calls is every exec as [cmd, args, opts] (the same array
// throughout), refused the commands that did not run, outside the paths a read asked for outside `dir` (answered null).
export function mountReal(dir, options = {}) {
  const base = realpathSync(tmpdir());
  if (typeof dir !== "string" || dir !== resolve(dir)) throw new Error(`mountReal: not a clean absolute path: ${dir}`);
  const real = realpathSync(dir);
  if (real === base || !inside(real, base)) throw new Error(`mountReal: the repo is not under the temp folder: ${dir}`);
  const io = realIo(dir);
  const calls = [], refused = [], outside = [];
  const refuse = (cmd, args, why) => {
    refused.push([cmd, args]);
    return Promise.reject(new Error(`mountReal: refused (${why}): ${cmd}`));
  };
  const name = (cmd) => String(cmd).split("/").pop();
  let running = 0;
  const guarded = (cmd, args = [], opts = {}) => {
    calls.push([cmd, args, opts]);
    const n = name(cmd);
    if (n !== "git" && n !== "sh") return refuse(cmd, args, "only git and sh run");
    if (n === "sh" && args.some((a) => typeof a === "string" && /trash/i.test(a))) return refuse(cmd, args, "a shell may not call the Trash");
    // The words after the script ("$1", "$2") may not be an absolute path outside the repo. A path written inside the
    // script text itself is not checked.
    if (n === "sh") {
      const words = args[0] === "-c" ? args.slice(2) : args;
      for (const w of words) {
        if (typeof w !== "string" || !w.startsWith("/")) continue;
        let target;
        try { target = realpathSync(resolve(w)); } catch { target = resolve(w); }
        if (!inside(target, real)) return refuse(cmd, args, "a path outside the temp repo");
      }
    }
    if (n === "git") {
      for (let i = 0; i < args.length; i++) {
        const a = String(args[i]);
        const long = gitDirs.find((o) => o.startsWith("--") && a.startsWith(`${o}=`));
        const value = gitDirs.includes(a) ? args[i + 1] : long ? a.slice(long.length + 1) : null;
        if (value === null || value === undefined) continue;
        let target;
        try { target = realpathSync(resolve(String(value))); } catch { target = resolve(String(value)); }
        if (!inside(target, real)) return refuse(cmd, args, "a repo outside the temp repo");
      }
    }
    return io.exec(cmd, args, opts);
  };
  // Counts the running commands, so `drained` can wait for the last one (a late call must not reach the next mount's guard).
  state.exec = async (...call) => {
    running++;
    try { return await guarded(...call); } finally { running--; }
  };
  const drained = async () => {
    let still = 0;
    await until(() => { still = running === 0 ? still + 1 : 0; return still === 3; }, "the last git command to end");
  };
  state.readTextFile = async (path, opts) => {
    if (typeof path !== "string" || !inside(resolve(path), real)) { outside.push(path); return null; }
    return io.readTextFile(path, opts);
  };
  focusRepo(real);
  const m = mountBoth(options);
  return Object.assign(m, { dir: real, refused, calls, outside, drained });
}
