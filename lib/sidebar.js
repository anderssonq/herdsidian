// Right sidebar state shared by the sidebar, the toolbar mod and the key router. Canonical copy:
// lib/sidebar.js. Pure (no Herdr or GPUI imports), so Node tests import it.
import { SIDEBAR_TABS } from "./keys.js";

// shared() key holding { tab }: shared (not localStorage) because several mods read it.
export const SIDEBAR_STORE = "herdsidian.sidebar";

export const readSidebar = (raw) => ({ tab: SIDEBAR_TABS.includes(raw?.tab) ? raw.tab : "notes" });

// A key or toolbar click that asks for tab `want`. `hidden` is the herdsidian block's hidden flag.
// Shown on that tab: hide. Hidden: show. Shown on another tab: only switch.
export function routeTab({ hidden, tab }, want) {
  const id = { id: "herdsidian" };
  if (!hidden && tab === want) return { tab, commands: [["layout.hide", id]] };
  return { tab: want, commands: hidden ? [["layout.show", id]] : [] };
}

// shared() key holding { order, split, splitTop }: the tab order, the split pair and the divider height.
export const SIDEBAR_LAYOUT_STORE = "herdsidian.sidebar-layout";

export const SIDEBAR_WIDTH = { rail: 44, narrow: 160, start: 380, max: 760, minPanel: 120 };

// A permutation of SIDEBAR_TABS: unknown and repeated ids dropped, missing ones appended in canonical order.
export function readOrder(value) {
  const kept = Array.isArray(value)
    ? value.filter((id, i) => SIDEBAR_TABS.includes(id) && value.indexOf(id) === i)
    : [];
  return [...kept, ...SIDEBAR_TABS.filter((id) => !kept.includes(id))];
}

const readSplit = (split) =>
  SIDEBAR_TABS.includes(split?.top) &&
  SIDEBAR_TABS.includes(split?.below) &&
  split.top !== split.below
    ? { top: split.top, below: split.below }
    : null;

export const readSidebarLayout = (raw) => ({
  order: readOrder(raw?.order),
  split: readSplit(raw?.split),
  splitTop:
    Number.isFinite(raw?.splitTop) && raw.splitTop >= SIDEBAR_WIDTH.minPanel ? raw.splitTop : null,
});

// `from` removed, then put at the index `to` had. Same or unknown ids give the same order.
export function moveTab(order, from, to) {
  const at = order.indexOf(to);
  if (from === to || !order.includes(from) || at < 0) return [...order];
  const next = order.filter((id) => id !== from);
  next.splice(at, 0, from);
  return next;
}

// The two drawn tabs from the stored top tab and the pair; `fix` is the pair to store when it differs.
export function resolveSplit(tab, split) {
  const pair = readSplit(split);
  if (!pair) return { top: tab, bottom: null, fix: undefined };
  if (tab === pair.top) return { top: tab, bottom: pair.below, fix: undefined };
  const bottom = tab === pair.below ? pair.top : pair.below;
  return { top: tab, bottom, fix: { top: tab, below: bottom } };
}

// shared() key holding the hidden tab ids (ADR-0011): a list of hidden, not shown, ids so a new tab starts enabled.
export const SIDEBAR_HIDDEN_STORE = "herdsidian.sidebar-hidden";

// The stored hidden list -> valid ids, unique, in `tabs` order. Not an array -> []. A list that names every tab -> [].
export function readHidden(raw, tabs = SIDEBAR_TABS) {
  if (!Array.isArray(raw)) return [];
  const ids = tabs.filter((id) => raw.includes(id));
  return ids.length === tabs.length ? [] : ids;
}

// `order` without the hidden ids. `hidden` is readHidden's output. Never empty.
export function enabledTabs(hidden, order = SIDEBAR_TABS) {
  const left = order.filter((id) => !(Array.isArray(hidden) && hidden.includes(id)));
  return left.length ? left : [...order];
}

// What is drawn, from the three raw stores: { tab, bottom, order, hidden, splitTop, repair }. A stored tab that is
// hidden reads as the first enabled tab of the stored order; a pair that names a hidden tab is no pair. `repair` is
// null, or the { tab?, split? } to store so the stores agree.
export function resolveSidebar(sidebarRaw, layoutRaw, hiddenRaw) {
  const hidden = readHidden(hiddenRaw);
  const layout = readSidebarLayout(layoutRaw);
  const order = enabledTabs(hidden, layout.order);
  const stored = readSidebar(sidebarRaw).tab;
  const tab = hidden.includes(stored) ? order[0] : stored;
  const pair = layout.split;
  const pairHidden = !!pair && (hidden.includes(pair.top) || hidden.includes(pair.below));
  const { bottom, fix } = pairHidden ? { bottom: null, fix: undefined } : resolveSplit(tab, pair);
  const repair = {};
  if (tab !== stored) repair.tab = tab;
  if (pairHidden) repair.split = null;
  else if (fix) repair.split = fix;
  return {
    tab,
    bottom,
    order,
    hidden,
    splitTop: layout.splitTop,
    repair: Object.keys(repair).length ? repair : null,
  };
}

// The plan of one press on a "Sidebar tabs" row: null when nothing may change (unknown id, or `id` is the last
// enabled tab), else { hidden, tab?, split? }. Keys that do not apply are left out, never set to undefined.
export function toggleHidden(sidebarRaw, layoutRaw, hiddenRaw, id, tabs = SIDEBAR_TABS) {
  if (!tabs.includes(id)) return null;
  const hidden = readHidden(hiddenRaw, tabs);
  if (hidden.includes(id)) return { hidden: hidden.filter((h) => h !== id) };
  const next = tabs.filter((t) => t === id || hidden.includes(t));
  if (next.length === tabs.length) return null;
  const plan = { hidden: next };
  const layout = readSidebarLayout(layoutRaw);
  if (readSidebar(sidebarRaw).tab === id) {
    // A tab of `tabs` missing from the stored order (a newer tab) still counts, after the stored ones.
    const order = [...layout.order.filter((t) => tabs.includes(t)), ...tabs.filter((t) => !layout.order.includes(t))];
    plan.tab = enabledTabs(next, order)[0];
  }
  if (layout.split && (layout.split.top === id || layout.split.below === id)) plan.split = null;
  return plan;
}

// The tabs whose body is shown: [top] or [top, bottom]. With `hiddenRaw` undefined the result is today's.
export function shownTabs(sidebarRaw, layoutRaw, hiddenRaw) {
  const { tab, bottom } = resolveSidebar(sidebarRaw, layoutRaw, hiddenRaw);
  return bottom ? [tab, bottom] : [tab];
}

// The right-click menu row of a tab, or null on the top tab.
export function splitMenu(tab, top, bottom) {
  if (tab === top) return null;
  return tab === bottom
    ? { op: "close-below", label: "Close below" }
    : { op: "open-below", label: "Open below" };
}

export function restoreWidth(stored) {
  const n = stored === null || stored === undefined || stored === "" ? NaN : Number(stored);
  return Number.isFinite(n) && n >= SIDEBAR_WIDTH.narrow && n <= SIDEBAR_WIDTH.max
    ? n
    : SIDEBAR_WIDTH.start;
}
