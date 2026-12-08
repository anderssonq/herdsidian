// The host side of images in the Changes tab diff (plan Decisions 1-5): per row, the sides to show, each one resolved
// alone into ready / large / bad. The work-tree side is the Notes pipeline with the repo root as the root; the HEAD
// side is `git ls-tree` plus one blob copy. Host work goes only through this.io. body() never throws.

import { exec } from "herdr";
import { LIMITS, blobCacheName, cacheName, classify } from "./image-resolve.js";
import { SVG_MAX, isSvgName, naturalOf } from "./image-check.js";
import { CACHE_REL, cachedText, cleanCache, ensure, ensureBlob, locate } from "./image-io.js";
import { imageSides, namesOf, parseTree, treeArgs } from "./changes-images.js";

const realIo = { exec, locate, ensure, ensureBlob, cachedText, cleanCache };

const BAD = (key) => ({ key, status: "bad" });

export class ChangesImages {
  // view() gives an array of the bodies the tab holds (null and non-image entries are skipped). Tests replace `io`.
  constructor(view, io = realIo) {
    this.view = view;
    this.io = io;
    this.copies = new Map(); // cache name -> its copy in flight, so one file is copied once
    this.last = new Set(); // the names of the last body made
    this.resolving = new Map(); // name -> holds: copied for bodies not made yet; each body releases only its own hold
    this.started = null; // the start cleanup, once per instance, after the first copy that wrote
    this.total = null; // the cache's bytes known since the last cleanup; null when unknown
    this.trimming = false;
  }

  // { image: { status, sides } }, or null for an SVG with no side ready (the tab then shows the text diff).
  async body(list, file) {
    const mine = new Set();
    try {
      const wanted = imageSides(file, list.head);
      const run = async ({ key, path }) => {
        try {
          const state = await (key === "before" ? this.before(list.root, path, mine) : this.after(list.root, path, mine));
          return state;
        } catch {
          return BAD(key);
        }
      };
      const sides = await Promise.all(wanted.map(run));
      if (isSvgName(file.path) && !sides.some((s) => s.status === "ready")) return null;
      const body = { image: { status: file.status, sides } };
      this.last = new Set(namesOf(body));
      return body;
    } catch {
      return null;
    } finally {
      for (const name of mine) this.release(name);
    }
  }

  // The work-tree side: locate, classify (a hidden folder is no reason to refuse), copy, header check.
  async after(root, path, mine) {
    const key = "after";
    const found = await this.io.locate(root, [path]);
    const checked = classify(found?.rootReal, found, LIMITS, { hidden: false });
    if (checked.status === "large") return { key, status: "large", size: checked.size };
    if (checked.status !== "ok") return BAD(key);
    const { real, size, mtime } = checked;
    const name = cacheName(real, size, mtime);
    if (!name || (isSvgName(name) && size > SVG_MAX)) return BAD(key);
    const result = await this.copy(name, size, mine, () => this.io.ensure({ rootReal: found.rootReal, real, size, mtime, name }));
    return this.ready(key, name, result, size);
  }

  // The HEAD side: the blob id and size from ls-tree, then one blob copy.
  async before(root, path, mine) {
    const key = "before";
    const out = await this.io.exec("git", treeArgs(root, path));
    if (!out || typeof out.stdout !== "string" || (typeof out.code === "number" && out.code !== 0)) return BAD(key);
    const tree = parseTree(out.stdout, path);
    if (!tree) return BAD(key);
    if (tree.size > LIMITS.imageBytes) return { key, status: "large", size: tree.size };
    const name = blobCacheName(tree.oid, path);
    if (!name || (isSvgName(name) && tree.size > SVG_MAX)) return BAD(key);
    const result = await this.copy(name, tree.size, mine, () => this.io.ensureBlob({ root, oid: tree.oid, name }));
    return this.ready(key, name, result, tree.size);
  }

  // The copy answer and the header check of one side.
  async ready(key, name, result, size) {
    if (!result?.ok || typeof result.hex !== "string") return BAD(key);
    const natural = await naturalOf(result.hex, name, (file) => this.io.cachedText(file));
    if (natural === false) return BAD(key);
    return { key, status: "ready", rel: `${CACHE_REL}/${name}`, name, natural, size };
  }

  // One copy per cache name at a time (as NoteImages.copy). A copy that worked is held in `resolving` from the
  // moment its result arrives (no gap after the copy leaves `copies`) until the body that asked is made.
  copy(name, size, mine, start) {
    const running = this.copies.get(name);
    const promise = running ?? this.begin(name, size, start);
    return promise.then((result) => {
      if (result?.ok) {
        if (!mine.has(name)) {
          mine.add(name);
          this.hold(name);
        }
        // The hold `begin` took closes the gap until here: this body now holds the name itself.
        if (!running) this.release(name);
      }
      return result;
    });
  }

  hold(name) {
    this.resolving.set(name, (this.resolving.get(name) ?? 0) + 1);
  }

  release(name) {
    const left = (this.resolving.get(name) ?? 0) - 1;
    if (left > 0) this.resolving.set(name, left);
    else this.resolving.delete(name);
  }

  begin(name, size, start) {
    const promise = Promise.resolve()
      .then(() => start())
      .then((result) => {
        if (result?.ok) this.hold(name);
        if (result?.ok && result.copied === true) this.wrote(size);
        return result;
      })
      .finally(() => {
        if (this.copies.get(name) === promise) this.copies.delete(name);
      });
    this.copies.set(name, promise);
    return promise;
  }

  // A copy wrote a file: the first one of this run starts the one start cleanup (it keeps what is held, and counts
  // the bytes); a later one only adds to the known total (a hit or a failed copy writes nothing, so it cleans nothing).
  wrote(bytes) {
    if (!this.started) this.started = this.clean(this.keep());
    else this.grew(bytes);
  }

  async clean(keep) {
    try {
      const result = await this.io.cleanCache(keep);
      this.total = Number.isFinite(result?.bytes) ? result.bytes : null;
    } catch {
      this.total = null;
    }
  }

  // A copy took the known total over the limit: clean again, keeping what is shown. Cleanups never overlap.
  async grew(bytes) {
    if (this.total === null) return;
    this.total += bytes;
    if (this.total <= LIMITS.cacheBytes || this.trimming) return;
    this.trimming = true;
    try {
      await this.clean(this.keep());
    } finally {
      this.trimming = false;
    }
  }

  // Nothing is shown any more: the copies of the last body are free for the cleanup. The holds in `resolving`
  // stay: bodies in flight still use them, and their finally blocks release them.
  drop() {
    this.last.clear();
  }

  // The names this tab shows or is copying: a cleanup never removes them.
  keep(extra = null) {
    const names = new Set([...this.copies.keys(), ...this.resolving.keys(), ...this.last]);
    if (extra) names.add(extra);
    let bodies = [];
    try {
      const held = this.view();
      if (Array.isArray(held)) bodies = held;
    } catch {
      // A view that fails holds nothing more.
    }
    for (const body of bodies) for (const name of namesOf(body)) names.add(name);
    return names;
  }

  holds(name) {
    return typeof name === "string" && this.keep().has(name);
  }
}
