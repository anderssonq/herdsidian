// The one-time migration of the person's layout file from the 1.12 shape (ADR-0022).
// Canonical copy: lib/layout-migrate.js; mods that use it carry a byte-identical copy (`npm run lint` checks it).
// Pure but for syncLayout's injected read and write: Node tests import it.
// It changes a file only when it has the exact 1.12 shape (five ids, each once, with their mods and props),
// and then only the fields 1.13 changes: the status bar goes, the headers and the footer get their new
// heights, the footer moves to herdsidian-status, the gutter padding and the lights move, and a Search
// block comes after the brand. Every other field (glass, theme, sizes, a person's edits) stays.

// The Search row added after the brand block (38 px: 4 + 30 + 4).
const SEARCH = { id: "sidebar-search", type: "block", content: { mod: "herdsidian-chrome", props: { search: true } }, size: { px: 38 } };

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Every node of the tree with that id, each with the node whose children hold it.
function findAll(node, id, parent = null, out = []) {
  if (!isObject(node)) return out;
  if (node.id === id) out.push({ node, parent });
  if (Array.isArray(node.children)) for (const child of node.children) findAll(child, id, node, out);
  return out;
}

// The one node with that id, or null when there is none or more than one.
function only(tree, id) {
  const hits = findAll(tree, id);
  return hits.length === 1 ? hits[0] : null;
}

const modOf = (node) => (isObject(node.content) ? node.content.mod : undefined);
const propsOf = (node) => (isObject(node.content) && isObject(node.content.props) ? node.content.props : {});

// True when the tree has a status bar block on herdsidian-status: the cheap gate over the live tree.
export function isOldShape(tree) {
  return findAll(tree, "status").some(({ node }) => node.type === "block" && modOf(node) === "herdsidian-status");
}

// The five nodes of the 1.12 shape, or null when the tree is anything else.
function oldNodes(tree) {
  const status = only(tree, "status");
  const brand = only(tree, "brand");
  const footer = only(tree, "sidebar-footer");
  const tabs = only(tree, "tabs");
  const body = only(tree, "work-body");
  if (!status || !brand || !footer || !tabs || !body) return null;
  if (!status.parent || status.node.type !== "block" || modOf(status.node) !== "herdsidian-status") return null;
  if (!brand.parent || modOf(brand.node) !== "herdsidian-chrome" || Object.hasOwn(propsOf(brand.node), "footer")) return null;
  if (modOf(footer.node) !== "herdsidian-chrome" || propsOf(footer.node).footer !== true) return null;
  if (modOf(tabs.node) !== "herdsidian-tabs") return null;
  return { status, brand, footer, tabs, body };
}

// The 1.13 file for a 1.12 file: { text, changed }. Anything else comes back as the same string, unchanged.
export function migrateLayout(text) {
  const same = { text, changed: false };
  if (typeof text !== "string") return same;
  let tree;
  try {
    tree = JSON.parse(text);
  } catch {
    return same;
  }
  try {
    if (!isObject(tree)) return same;
    const old = oldNodes(tree);
    if (!old) return same;

    const { status, brand, footer, tabs, body } = old;
    status.parent.children = status.parent.children.filter((c) => c !== status.node);
    brand.node.size = { px: 40 };
    tabs.node.size = { px: 38 };
    footer.node.size = { px: 44 };
    footer.node.content.mod = "herdsidian-status";
    body.node.padding = [2, 4];
    if (Object.hasOwn(tree, "traffic_lights")) tree.traffic_lights = [16, 13];
    if (!findAll(tree, SEARCH.id).length) {
      const siblings = brand.parent.children;
      // A JSON copy: Herdr's QuickJS has no structuredClone.
      siblings.splice(siblings.indexOf(brand.node) + 1, 0, JSON.parse(JSON.stringify(SEARCH)));
    }
    return { text: JSON.stringify(tree, null, 2) + "\n", changed: true };
  } catch {
    return same;
  }
}

// Reads the layout file, migrates it, and writes it once, only if the file is still the text it read
// (the compare-and-swap of syncGutter). "written", "same" (nothing to do, or the read failed) or "lost"
// (the write was refused or failed). Never throws.
export async function syncLayout({ path, read, write }) {
  let text, next;
  try {
    text = await read(path);
    next = migrateLayout(text);
  } catch {
    return "same";
  }
  if (!next.changed) return "same";
  try {
    await write(path, next.text, text);
    return "written";
  } catch {
    return "lost";
  }
}
