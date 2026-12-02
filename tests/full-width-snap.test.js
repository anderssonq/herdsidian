// The snap rule of the full-width sidebar (plan rev 2, Decisions 8 and 9, critical): workMin, normalMax, snapState,
// dragSeen, releaseWidth, edgeRelease, and the size options of fullOn, fullOff and fullState. Pure functions of
// lib/sidebar.js with injected sizes. Written from the plan's contracts only.
// Every expected value comes from the exported SNAP and SIDEBAR_WIDTH through the formulas written below, so a retune
// of the columns, the floor or the back-off needs no unlock. The plan's literal worked examples live in
// full-width-view.test.js. Middle cases first: a 1920 or 1536 px window, font 14, the left sidebar at 248 px.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fullLayout, apply } from "./support/full-width-kit.js";

// A namespace import, so a missing export fails each test, not the whole file.
const S = await import("../lib/sidebar.js");

const BLOCK = "herdsidian";
const LEFT_PX = 248; // the left sidebar's px in fullLayout()
const WINDOWS = Object.freeze([1100, 1280, 1366, 1440, 1536, 1680, 1920, 2560, 3008, 3440, 3840]);
const FONTS = Object.freeze([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
// Not numbers, or numbers the rule must not take: each falls back to the default.
const BAD_NUMBERS = Object.freeze([undefined, null, 0, -5, Number.NaN, Number.POSITIVE_INFINITY, "20", "abc"]);
const GARBAGE = Object.freeze([undefined, null, {}, [], "abc", 42, Number.NaN, true]);

// Freezes a value and everything in it, so a function that mutates its input throws.
function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

// The export, or a failed assertion that names it (red before the code exists).
function fn(name) {
  assert.equal(typeof S[name], "function", `lib/sidebar.js exports ${name}()`);
  return S[name];
}
function snap() {
  assert.ok(S.SNAP && typeof S.SNAP === "object", "lib/sidebar.js exports SNAP");
  return S.SNAP;
}
function widths() {
  assert.ok(S.SIDEBAR_WIDTH && typeof S.SIDEBAR_WIDTH === "object", "lib/sidebar.js exports SIDEBAR_WIDTH");
  return S.SIDEBAR_WIDTH;
}

// --- The plan's formulas, written here (not the code's own helpers). ---
const usable = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;

// workMin = max(floor, ceil(cols x font x cell x cellWidth - 1e-9) + chrome); a bad font or cell width takes its
// default. The epsilon (ruling 5) keeps a float error such as 396.00000000000006 from adding 1 px.
function expectedWorkMin(fontSize, cellWidth) {
  const N = snap();
  const f = usable(fontSize) ? fontSize : N.font;
  const c = usable(cellWidth) ? cellWidth : 1;
  return Math.max(N.floor, Math.ceil(N.cols * f * N.cell * c - 1e-9) + N.chrome);
}

// limit = viewport - (left > 0 ? left + divider : 0) - divider - workMin; null for an unknown viewport.
function expectedLimit({ viewport, left = 0, divider = 1, fontSize, cellWidth }) {
  if (!usable(viewport)) return null;
  return viewport - (left > 0 ? left + divider : 0) - divider - expectedWorkMin(fontSize, cellWidth);
}

// releaseWidth: narrow .. limit - back (never below narrow); limit null -> restoreWidth (narrow..max, else start).
function expectedRelease(px, limit) {
  const { narrow, start, max } = widths();
  if (limit === null) return px >= narrow && px <= max ? px : start;
  return Math.max(narrow, Math.min(px, limit - snap().back));
}

// --- Fixtures. ---
const tree = (options) => deepFreeze(fullLayout(options));
const env = (viewport, extra = {}) => Object.freeze({ viewport, fontSize: 14, cellWidth: 1, ...extra });
const withoutWork = (options) => {
  const t = fullLayout(options);
  t.children = t.children.filter((c) => c.id !== "work");
  return deepFreeze(t);
};
const withoutLeft = (options) => {
  const t = fullLayout(options);
  t.children = t.children.filter((c) => c.id !== "sidebar");
  return deepFreeze(t);
};
const withoutMax = (options) => {
  const t = fullLayout(options);
  delete t.children.find((c) => c.id === BLOCK).max;
  return deepFreeze(t);
};
const withDivider = (width, options) => {
  const t = fullLayout(options);
  t.divider = { width };
  return deepFreeze(t);
};
// The full-width tree: the block weight-sized, work and (by default) the left sidebar hidden.
const fullTree = ({ left = false } = {}) => tree({ size: { weight: 1 }, left, work: false });
const resize = (px) => ["layout.resize", { id: BLOCK, px }];
const SHOW_WORK = ["layout.show", { id: "work" }];
const SHOW_LEFT = ["layout.show", { id: "sidebar" }];

// The limit of the default middle case: a 1920 window, font 14, the left sidebar shown at 248 px.
const limit1920 = () => expectedLimit({ viewport: 1920, left: LEFT_PX, fontSize: 14 });

// ---------------------------------------------------------------------------------------------------------------
// The worked example, step by step from the SNAP values.

test("worked example: a 1920 window at font 14 with the left sidebar shown snaps one px past viewport - 249 - 1 - workMin", () => {
  const N = snap();
  const columns = Math.ceil(N.cols * 14 * N.cell - 1e-9); // the px of SNAP.cols terminal columns at font 14
  const work = Math.max(N.floor, columns + N.chrome);
  const limit = 1920 - (LEFT_PX + 1) - 1 - work;
  // The plan's literal worked example, only while SNAP holds the approved values.
  if (N.cols === 60 && N.floor === 360 && N.cell === 0.6 && N.chrome === 22) assert.equal(limit, 1144);

  assert.equal(fn("workMin")({ fontSize: 14 }), work);
  assert.equal(fn("normalMax")({ viewport: 1920, left: LEFT_PX, fontSize: 14 }), limit);

  const atLimit = fn("snapState")(tree({ width: limit }), env(1920));
  assert.equal(atLimit.limit, limit);
  assert.equal(atLimit.over, false);
  assert.equal(atLimit.width, null);

  const past = fn("snapState")(tree({ width: limit + 1 }), env(1920));
  assert.equal(past.limit, limit);
  assert.equal(past.over, true);
  assert.equal(past.width, Math.max(widths().narrow, limit - N.back));
});

// ---------------------------------------------------------------------------------------------------------------
// workMin

test("workMin: font 14 is max(floor, ceil(cols x 14 x cell) + chrome), a whole number, never below the floor", () => {
  const got = fn("workMin")({ fontSize: 14 });
  assert.equal(got, expectedWorkMin(14, 1));
  assert.ok(Number.isInteger(got), `${got} is a whole number of px`);
  assert.ok(got >= snap().floor);
});

test("workMin: a small font gives the floor", () => {
  const N = snap();
  // A font whose columns plus chrome are half of the floor, whatever SNAP holds.
  const small = (N.floor - N.chrome) / (N.cols * N.cell) / 2;
  assert.equal(fn("workMin")({ fontSize: small }), N.floor);
  assert.equal(fn("workMin")({ fontSize: 8 }), expectedWorkMin(8, 1));
});

test("workMin: a cell width of 1.25 scales the columns", () => {
  const scaled = fn("workMin")({ fontSize: 14, cellWidth: 1.25 });
  assert.equal(scaled, expectedWorkMin(14, 1.25));
  if (expectedWorkMin(14, 1) > snap().floor) assert.ok(scaled > fn("workMin")({ fontSize: 14 }));
});

test("workMin: a part of a column counts as a whole column (ceil, not round or floor)", () => {
  const N = snap();
  // With the approved SNAP a cell width of 1.01 at font 14 gives a fraction under one half: round and floor give 1 px less.
  const raw = N.cols * 14 * N.cell * 1.01;
  assert.equal(fn("workMin")({ fontSize: 14, cellWidth: 1.01 }), expectedWorkMin(14, 1.01));
  assert.equal(fn("workMin")({ fontSize: 14, cellWidth: 1.01 }), Math.max(N.floor, Math.ceil(raw - 1e-9) + N.chrome));
});

test("workMin: a float error just above a whole number of px does not add 1 px (the 1e-9 epsilon)", () => {
  const N = snap();
  // With the approved SNAP, 60 x 10 x 0.6 x 1.1 is 396.00000000000006 in floats: the columns are exactly 396 px.
  const raw = N.cols * 10 * N.cell * 1.1;
  const got = fn("workMin")({ fontSize: 10, cellWidth: 1.1 });
  assert.equal(got, expectedWorkMin(10, 1.1));
  if (Math.abs(raw - Math.round(raw)) < 1e-6) assert.equal(got, Math.max(N.floor, Math.round(raw) + N.chrome));
});

test("workMin: a bigger font gives a wider work column (font 20 over font 14)", () => {
  assert.equal(fn("workMin")({ fontSize: 20 }), expectedWorkMin(20, 1));
  assert.ok(fn("workMin")({ fontSize: 20 }) >= fn("workMin")({ fontSize: 14 }));
});

test("workMin: a missing, 0, negative, NaN, infinite or string font takes SNAP.font", () => {
  const byDefault = expectedWorkMin(snap().font, 1);
  assert.equal(fn("workMin")(), byDefault);
  assert.equal(fn("workMin")({}), byDefault);
  for (const bad of BAD_NUMBERS) {
    assert.equal(fn("workMin")({ fontSize: bad }), byDefault, `fontSize ${String(bad)}`);
    assert.equal(fn("workMin")({ fontSize: bad, cellWidth: 1.25 }), expectedWorkMin(snap().font, 1.25), `fontSize ${String(bad)}, cell 1.25`);
  }
});

test("workMin: a missing, 0, negative, NaN, infinite or string cell width takes 1", () => {
  for (const bad of BAD_NUMBERS) {
    assert.equal(fn("workMin")({ fontSize: 16, cellWidth: bad }), expectedWorkMin(16, 1), `cellWidth ${String(bad)}`);
  }
});

test("workMin: never below the floor over a sweep of fonts and cell widths", () => {
  for (const fontSize of [1, 4, 6, 8, ...FONTS, 24, 32]) {
    for (const cellWidth of [0.5, 1, 1.25, 2]) {
      const got = fn("workMin")({ fontSize, cellWidth });
      assert.ok(got >= snap().floor, `font ${fontSize}, cell ${cellWidth}: ${got}`);
      assert.equal(got, expectedWorkMin(fontSize, cellWidth), `font ${fontSize}, cell ${cellWidth}`);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// normalMax

test("normalMax: 1920 and 1440 windows with the left sidebar at 248 and at 0", () => {
  for (const viewport of [1920, 1440]) {
    for (const left of [LEFT_PX, 0]) {
      const want = expectedLimit({ viewport, left, fontSize: 14 });
      assert.equal(fn("normalMax")({ viewport, left, divider: 1, fontSize: 14 }), want, `${viewport}, left ${left}`);
      // The written formula, spelled out: viewport - (left + divider) - divider - workMin.
      const leftPart = left > 0 ? left + 1 : 0;
      assert.equal(want, viewport - leftPart - 1 - expectedWorkMin(14, 1));
    }
  }
});

test("normalMax: the left sidebar at 0 takes no divider, so hiding it raises the limit by its px + 1", () => {
  const shown = fn("normalMax")({ viewport: 1920, left: LEFT_PX, fontSize: 14 });
  const hidden = fn("normalMax")({ viewport: 1920, left: 0, fontSize: 14 });
  assert.equal(hidden - shown, LEFT_PX + 1);
  assert.equal(fn("normalMax")({ viewport: 1920, fontSize: 14 }), hidden, "left defaults to 0");
});

test("normalMax: the divider width counts twice with the left sidebar and once without", () => {
  assert.equal(fn("normalMax")({ viewport: 1920, left: LEFT_PX, divider: 3, fontSize: 14 }),
    expectedLimit({ viewport: 1920, left: LEFT_PX, divider: 3, fontSize: 14 }));
  assert.equal(fn("normalMax")({ viewport: 1920, left: 0, divider: 3, fontSize: 14 }),
    expectedLimit({ viewport: 1920, left: 0, divider: 3, fontSize: 14 }));
});

test("normalMax: the font and the cell width move the limit through workMin", () => {
  assert.equal(fn("normalMax")({ viewport: 1920, left: LEFT_PX, fontSize: 20 }), expectedLimit({ viewport: 1920, left: LEFT_PX, fontSize: 20 }));
  assert.equal(fn("normalMax")({ viewport: 1920, left: LEFT_PX, fontSize: 14, cellWidth: 1.25 }),
    expectedLimit({ viewport: 1920, left: LEFT_PX, fontSize: 14, cellWidth: 1.25 }));
  assert.equal(fn("normalMax")({ viewport: 1920, left: LEFT_PX }), expectedLimit({ viewport: 1920, left: LEFT_PX }), "no font: SNAP.font");
});

test("normalMax: zoom 1.25 is a smaller window in layout px (viewport / zoom)", () => {
  const viewport = 1920 / 1.25;
  assert.equal(fn("normalMax")({ viewport, left: LEFT_PX, fontSize: 14 }), expectedLimit({ viewport, left: LEFT_PX, fontSize: 14 }));
  assert.equal(limit1920() - expectedLimit({ viewport, left: LEFT_PX, fontSize: 14 }), 1920 - viewport);
});

test("normalMax: a missing, 0, negative, NaN, infinite or string viewport gives null", () => {
  for (const viewport of BAD_NUMBERS) {
    assert.equal(fn("normalMax")({ viewport, left: LEFT_PX, fontSize: 14 }), null, `viewport ${String(viewport)}`);
  }
  assert.equal(fn("normalMax")(), null);
  assert.equal(fn("normalMax")({}), null);
});

// ---------------------------------------------------------------------------------------------------------------
// snapState: the limit

test("snapState: a 500 px sidebar in a 1920 window is not over; the limit counts the shown left sidebar", () => {
  const limit = limit1920();
  const px = Math.min(500, limit - snap().back - 1); // 500, or a normal width under an extreme retune
  const s = fn("snapState")(tree({ width: px }), env(1920));
  assert.deepEqual(s, { limit, over: false, width: null });
});

test("snapState: the left sidebar hidden raises the limit by its px + divider", () => {
  const shown = fn("snapState")(tree({ width: 500 }), env(1920));
  const hidden = fn("snapState")(tree({ width: 500, left: false }), env(1920));
  assert.equal(hidden.limit, expectedLimit({ viewport: 1920, left: 0, fontSize: 14 }));
  assert.equal(hidden.limit - shown.limit, LEFT_PX + 1);
  // A px over the limit with the left sidebar shown is a normal width with it hidden.
  const px = shown.limit + 1;
  assert.equal(fn("snapState")(tree({ width: px }), env(1920)).over, true);
  assert.equal(fn("snapState")(tree({ width: px, left: false }), env(1920)).over, false);
});

test("snapState: a layout with no left sidebar node has a limit with no left part", () => {
  const s = fn("snapState")(withoutLeft({ width: 500 }), env(1920));
  assert.equal(s.limit, expectedLimit({ viewport: 1920, left: 0, fontSize: 14 }));
});

test("snapState: the divider is the root's divider width", () => {
  const s = fn("snapState")(withDivider(3, { width: 500 }), env(1920));
  assert.equal(s.limit, expectedLimit({ viewport: 1920, left: LEFT_PX, divider: 3, fontSize: 14 }));
});

test("snapState: over only past the limit: limit - 1 and limit are not over, limit + 1 is", () => {
  const limit = limit1920();
  for (const [px, over] of [[limit - 1, false], [limit, false], [limit + 1, true]]) {
    const s = fn("snapState")(tree({ width: px }), env(1920));
    assert.equal(s.over, over, `px ${px}`);
    assert.equal(s.width, over ? expectedRelease(px, limit) : null, `px ${px}`);
  }
});

test("snapState: a sidebar dragged far past the limit gives width = releaseWidth(px, limit) = limit - back", () => {
  const limit = limit1920();
  const px = limit + 300;
  const s = fn("snapState")(tree({ width: px }), env(1920));
  assert.equal(s.over, true);
  assert.equal(s.width, expectedRelease(px, limit));
  assert.equal(s.width, Math.max(widths().narrow, limit - snap().back));
});

test("snapState: zoom 1.25 (viewport / zoom) lowers the limit, so a px fine at zoom 1 is over", () => {
  const zoomed = 1920 / 1.25;
  const limit = expectedLimit({ viewport: zoomed, left: LEFT_PX, fontSize: 14 });
  const px = limit + 1;
  const s = fn("snapState")(tree({ width: px }), env(zoomed));
  assert.equal(s.limit, limit);
  assert.equal(s.over, true);
  assert.equal(s.width, expectedRelease(px, limit));
  assert.equal(fn("snapState")(tree({ width: px }), env(1920)).over, false, "the same px at zoom 1");
});

test("snapState: a bigger font lowers the limit, so a px fine at font 14 is over at font 20", () => {
  const limit = expectedLimit({ viewport: 1920, left: LEFT_PX, fontSize: 20 });
  const px = limit + 1;
  const s = fn("snapState")(tree({ width: px }), env(1920, { fontSize: 20 }));
  assert.equal(s.limit, limit);
  assert.equal(s.over, true);
  // Only when font 20 needs a wider work column than font 14 (not both at the floor).
  if (limit < limit1920()) assert.equal(fn("snapState")(tree({ width: px }), env(1920, { fontSize: 14 })).over, false);
});

test("snapState: the cell width and a missing font follow workMin", () => {
  const scaled = fn("snapState")(tree({ width: 500 }), env(1920, { cellWidth: 1.25 }));
  assert.equal(scaled.limit, expectedLimit({ viewport: 1920, left: LEFT_PX, fontSize: 14, cellWidth: 1.25 }));
  const noFont = fn("snapState")(tree({ width: 500 }), { viewport: 1920 });
  assert.equal(noFont.limit, expectedLimit({ viewport: 1920, left: LEFT_PX }));
});

// ---------------------------------------------------------------------------------------------------------------
// snapState: when there is no snap

test("snapState: an unknown viewport gives limit null and never over", () => {
  const wide = tree({ width: 5000 });
  for (const e of [undefined, {}, { viewport: 0 }, { viewport: -1920 }, { viewport: Number.NaN }, { viewport: "1920" }, { viewport: null }]) {
    const s = fn("snapState")(wide, e);
    assert.equal(s.limit, null, `env ${JSON.stringify(e)}`);
    assert.equal(s.over, false, `env ${JSON.stringify(e)}`);
    assert.equal(s.width, null, `env ${JSON.stringify(e)}`);
  }
});

test("snapState: a limit below 160 never snaps; a limit of exactly 160 does", () => {
  const { narrow } = widths();
  // The window where the limit is narrow - 1 with the left sidebar shown at font 14.
  const viewport = narrow - 1 + (LEFT_PX + 1) + 1 + expectedWorkMin(14, 1);
  const low = fn("snapState")(tree({ width: 400 }), env(viewport));
  assert.equal(low.limit, narrow - 1);
  assert.equal(low.over, false);
  assert.equal(low.width, null);

  const atNarrow = fn("snapState")(tree({ width: narrow + 1 }), env(viewport + 1));
  assert.equal(atNarrow.limit, narrow);
  assert.equal(atNarrow.over, true);
  assert.equal(atNarrow.width, narrow, "the back-off never goes under narrow");
});

test("snapState: not over when the layout cannot do full width or is not at a normal px width", () => {
  const px = limit1920() + 200;
  const cases = {
    "work hidden": tree({ width: px, work: false }),
    "block hidden": tree({ width: px, hidden: true }),
    "weight size": tree({ size: { weight: 1 } }),
    "weight size with a px beside it": tree({ size: { weight: 1, px } }),
    "no work node": withoutWork({ width: px }),
    "max 760": tree({ width: px, max: 760 }),
    "full width on": fullTree(),
  };
  for (const [name, t] of Object.entries(cases)) {
    const s = fn("snapState")(t, env(1920));
    assert.equal(s.over, false, name);
    assert.equal(s.width, null, name);
  }
  assert.equal(fn("snapState")(tree({ width: px }), env(1920)).over, true, "control: the same px in the normal layout");
});

test("snapState: a block with no max can do full width, so it is over past the limit", () => {
  const limit = limit1920();
  assert.equal(fn("snapState")(withoutMax({ width: limit }), env(1920)).over, false, "at the limit");
  const s = fn("snapState")(withoutMax({ width: limit + 1 }), env(1920));
  assert.equal(s.limit, limit);
  assert.equal(s.over, true);
  assert.equal(s.width, expectedRelease(limit + 1, limit));
});

// ---------------------------------------------------------------------------------------------------------------
// dragSeen: a drag step, not a program

test("dragSeen: a px change with the same viewport is a drag step", () => {
  assert.equal(fn("dragSeen")({ px: 500, viewport: 1920 }, { px: 520, viewport: 1920 }), true);
  assert.equal(fn("dragSeen")({ px: 1000, viewport: 1536 }, { px: 980, viewport: 1536 }, 380), true, "another ownPx");
});

test("dragSeen: the same px is not a drag step", () => {
  assert.equal(fn("dragSeen")({ px: 500, viewport: 1920 }, { px: 500, viewport: 1920 }), false);
});

test("dragSeen: a viewport change is a window resize, not a drag step", () => {
  assert.equal(fn("dragSeen")({ px: 500, viewport: 1920 }, { px: 520, viewport: 1440 }), false, "window made smaller");
  assert.equal(fn("dragSeen")({ px: 500, viewport: 1440 }, { px: 520, viewport: 1920 }), false, "window made bigger");
  assert.equal(fn("dragSeen")({ px: 500, viewport: 1920 }, { px: 500, viewport: 1440 }), false);
});

test("dragSeen: a px the sidebar asked for itself (collapse, expand, full width off) is not a drag step", () => {
  assert.equal(fn("dragSeen")({ px: 500, viewport: 1920 }, { px: 44, viewport: 1920 }, 44), false, "collapse");
  assert.equal(fn("dragSeen")({ px: 44, viewport: 1920 }, { px: 500, viewport: 1920 }, 500), false, "expand");
  assert.equal(fn("dragSeen")({ px: 1500, viewport: 1920 }, { px: 1104, viewport: 1920 }, 1104), false, "full width off");
  // After its own px, a drag by the person is a drag step again.
  assert.equal(fn("dragSeen")({ px: 500, viewport: 1920 }, { px: 530, viewport: 1920 }, 500), true);
});

test("dragSeen: a start with no sample (an old wide px) is not a drag step", () => {
  const wide = { px: 3000, viewport: 1920 };
  assert.equal(fn("dragSeen")(undefined, wide), false);
  assert.equal(fn("dragSeen")(null, wide), false);
  assert.equal(fn("dragSeen")({}, wide), false);
});

test("dragSeen: a sample with a missing or non-finite px or viewport is not a drag step", () => {
  const good = { px: 500, viewport: 1920 };
  const bad = [
    undefined, null, {}, "500",
    { px: 520 }, { viewport: 1920 },
    { px: Number.NaN, viewport: 1920 }, { px: 520, viewport: Number.NaN },
    { px: "520", viewport: 1920 }, { px: 520, viewport: "1920" },
    { px: Number.POSITIVE_INFINITY, viewport: 1920 },
  ];
  for (const sample of bad) {
    assert.equal(fn("dragSeen")(good, sample), false, `now ${JSON.stringify(sample)}`);
    assert.equal(fn("dragSeen")(sample, good), false, `prev ${JSON.stringify(sample)}`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// releaseWidth: the released and restored width, with its back-off

test("releaseWidth: a width inside the range is kept", () => {
  const limit = limit1920();
  const px = Math.min(500, limit - snap().back - 1); // 500, or a normal width under an extreme retune
  assert.equal(fn("releaseWidth")(px, limit), px);
  assert.equal(fn("releaseWidth")(limit - snap().back, limit), limit - snap().back, "the top of the range");
});

test("releaseWidth: under the range gives 160", () => {
  const { narrow } = widths();
  for (const px of [100, 44, 0, narrow - 1]) assert.equal(fn("releaseWidth")(px, limit1920()), narrow, `px ${px}`);
  assert.equal(fn("releaseWidth")(narrow, limit1920()), narrow);
});

test("releaseWidth: above the range gives limit - back, also at limit - 1, limit and limit + 1", () => {
  const limit = limit1920();
  const top = limit - snap().back;
  for (const px of [top + 1, limit - 1, limit, limit + 1, limit + 700, 9000]) {
    assert.equal(fn("releaseWidth")(px, limit), top, `px ${px}`);
  }
});

test("releaseWidth: hysteresis: the released width is SNAP.back under the limit, so a drag of back px does not snap again", () => {
  const limit = limit1920();
  const released = fn("releaseWidth")(limit + 1, limit);
  const back = snap().back;
  assert.equal(fn("snapState")(tree({ width: released }), env(1920)).over, false, "at the released width");
  assert.equal(fn("snapState")(tree({ width: released + back }), env(1920)).over, false, "back px wider");
  assert.equal(fn("snapState")(tree({ width: released + back + 1 }), env(1920)).over, true, "back + 1 px wider");
});

test("releaseWidth: a limit so low that limit - back < 160 gives 160", () => {
  const { narrow } = widths();
  const limit = narrow + snap().back - 20;
  for (const px of [100, 300, 1000]) assert.equal(fn("releaseWidth")(px, limit), narrow, `px ${px}`);
});

test("releaseWidth: limit null gives restoreWidth (160..max, else start)", () => {
  const { narrow, start, max } = widths();
  for (const px of [500, 1000, narrow, max, 2000]) {
    assert.equal(fn("releaseWidth")(px, null), expectedRelease(px, null), `px ${px}`);
    assert.equal(fn("releaseWidth")(px, null), fn("restoreWidth")(px), `px ${px}`);
  }
  for (const px of [44, narrow - 1, max + 1]) assert.equal(fn("releaseWidth")(px, null), start, `px ${px}`);
});

test("releaseWidth: never over its limit and never under 160, over a sweep of px and limits", () => {
  const { narrow } = widths();
  const back = snap().back;
  for (let limit = narrow; limit <= 4000; limit += 37) {
    for (let px = 0; px <= 12000; px += 53) {
      const got = fn("releaseWidth")(px, limit);
      assert.equal(got, expectedRelease(px, limit), `px ${px}, limit ${limit}`);
      assert.ok(got >= narrow, `px ${px}, limit ${limit}: ${got} under narrow`);
      assert.ok(got <= Math.max(narrow, limit - back), `px ${px}, limit ${limit}: ${got} over limit - back`);
      assert.ok(got <= limit, `px ${px}, limit ${limit}: ${got} is over`);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// edgeRelease: the handle's release

test("edgeRelease: a release in the middle of the window gives viewport - x", () => {
  const limit = limit1920();
  const px = Math.min(700, limit - snap().back - 1); // 700, or a normal width under an extreme retune
  assert.equal(fn("edgeRelease")({ x: 1920 - px, viewport: 1920, limit }), px);
  assert.equal(fn("edgeRelease")({ x: 1000, viewport: 1920, limit }), expectedRelease(920, limit));
});

test("edgeRelease: a release far to the left of the limit gives limit - back", () => {
  const limit = limit1920();
  const grab = snap().grab;
  for (const x of [grab, grab + 1, 200, 1920 - limit, 1920 - limit + snap().back - 1]) {
    assert.equal(fn("edgeRelease")({ x, viewport: 1920, limit }), limit - snap().back, `x ${x}`);
  }
});

test("edgeRelease: a release near the right edge gives 160", () => {
  const { narrow } = widths();
  for (const x of [1920 - 10, 1920 - narrow + 1, 1920]) {
    assert.equal(fn("edgeRelease")({ x, viewport: 1920, limit: limit1920() }), narrow, `x ${x}`);
  }
  assert.equal(fn("edgeRelease")({ x: 1920 - narrow, viewport: 1920, limit: limit1920() }), narrow);
});

test("edgeRelease: x under SNAP.grab cancels (a click is not a drag); x at SNAP.grab does not", () => {
  const grab = snap().grab;
  for (const x of [0, 1, grab - 1]) assert.equal(fn("edgeRelease")({ x, viewport: 1920, limit: limit1920() }), null, `x ${x}`);
  assert.notEqual(fn("edgeRelease")({ x: grab, viewport: 1920, limit: limit1920() }), null);
});

test("edgeRelease: a non-finite x gives null", () => {
  for (const x of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, "700", {}]) {
    assert.equal(fn("edgeRelease")({ x, viewport: 1920, limit: limit1920() }), null, `x ${String(x)}`);
  }
});

test("edgeRelease: limit null gives restoreWidth(viewport - x)", () => {
  assert.equal(fn("edgeRelease")({ x: 920, viewport: 1920, limit: null }), expectedRelease(1000, null));
  assert.equal(fn("edgeRelease")({ x: 1900 - 20, viewport: 1920, limit: null }), expectedRelease(40, null));
});

test("edgeRelease: with the left sidebar not coming back the limit has no left part, so the released width is wider", () => {
  const withLeft = expectedLimit({ viewport: 1920, left: LEFT_PX, fontSize: 14 });
  const noLeft = expectedLimit({ viewport: 1920, left: 0, fontSize: 14 });
  const x = 100; // far to the left: the clamp decides
  assert.equal(fn("edgeRelease")({ x, viewport: 1920, limit: noLeft }), expectedRelease(1920 - x, noLeft));
  assert.equal(fn("edgeRelease")({ x, viewport: 1920, limit: withLeft }), expectedRelease(1920 - x, withLeft));
  assert.ok(expectedRelease(1920 - x, noLeft) > expectedRelease(1920 - x, withLeft));
});

// ---------------------------------------------------------------------------------------------------------------
// The size options of fullOn, fullOff and fullState

test("fullOn(tree, { width }) stores that width and runs the table's commands", () => {
  const limit = limit1920();
  const t = tree({ width: limit + 120 });
  const s = fn("snapState")(t, env(1920));
  assert.equal(s.over, true, "precondition");
  const plan = fn("fullOn")(t, { width: s.width });
  assert.deepEqual(plan.record, { width: s.width, left: true, work: true });
  assert.deepEqual(plan.commands, fn("fullOn")(t).commands);
  assert.deepEqual(plan.commands, [
    ["layout.hide", { id: "sidebar" }],
    ["layout.hide", { id: "work" }],
    ["layout.resize", { id: BLOCK, weight: 1 }],
  ]);
});

test("fullOn(tree, { width }) with the left sidebar hidden keeps left: false", () => {
  const plan = fn("fullOn")(tree({ width: 1500, left: false }), { width: 900 });
  assert.deepEqual(plan.record, { width: 900, left: false, work: true });
  assert.deepEqual(plan.commands, [["layout.hide", { id: "work" }], ["layout.resize", { id: BLOCK, weight: 1 }]]);
});

test("fullOn(tree, { width }) with a non-finite width stores the table's width", () => {
  const t = tree({ width: 1000 });
  for (const width of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, "900", "rail"]) {
    assert.deepEqual(fn("fullOn")(t, { width }).record, { width: 1000, left: true, work: true }, `width ${String(width)}`);
  }
});

test("fullOff(tree, raw, { px }) resizes to that px and still restores the left sidebar and the work column per the record", () => {
  const t = fullTree();
  assert.deepEqual(fn("fullOff")(t, { width: 500, left: true, work: true }, { px: 700 }).commands, [resize(700), SHOW_WORK, SHOW_LEFT]);
  assert.deepEqual(fn("fullOff")(t, { width: 500, left: false, work: true }, { px: 700 }).commands, [resize(700), SHOW_WORK]);
  assert.deepEqual(fn("fullOff")(t, null, { px: 700 }).commands, [resize(700), SHOW_WORK, SHOW_LEFT], "no record: the defaults");
});

test("fullOff(tree, raw, { px }) with a non-finite px uses the table's px", () => {
  const t = fullTree();
  for (const px of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, "700"]) {
    assert.deepEqual(fn("fullOff")(t, { width: 500, left: true, work: true }, { px }).commands, [resize(500), SHOW_WORK, SHOW_LEFT], `px ${String(px)}`);
  }
});

test("the handle: release at x in a 1920 window ends full width at viewport - x, back to a normal tree that is not over", () => {
  const record = { width: 500, left: true, work: true };
  const t = fullTree();
  // The handle's limit counts the left sidebar because the record brings it back.
  const limit = expectedLimit({ viewport: 1920, left: LEFT_PX, fontSize: 14 });
  const want = Math.min(700, limit - snap().back - 1); // 700, or a normal width under an extreme retune
  const px = fn("edgeRelease")({ x: 1920 - want, viewport: 1920, limit });
  assert.equal(px, want);
  const off = fn("fullOff")(t, record, { px });
  const after = apply(t, off.commands);
  assert.deepEqual(after, fullLayout({ width: want }));
  assert.equal(fn("snapState")(after, env(1920)).over, false);
  assert.equal(fn("fullState")(after, null).on, false);
});

// fullState settle rows that keep a px: "block hidden, px, record" and "block shown, px, record".
const SETTLE_ROWS = Object.freeze({
  "block hidden, px, record": (px, left) => tree({ width: px, hidden: true, work: false, left }),
  "block shown, px, record (an edge drag ended full width)": (px, left) => tree({ width: px, work: false, left }),
});

test("fullState(tree, raw, env): a px above limit - back is first resized to releaseWidth(px, limit) (left sidebar stays hidden)", () => {
  const record = { width: 500, left: false, work: true };
  const limit = expectedLimit({ viewport: 1920, left: 0, fontSize: 14 });
  for (const [name, make] of Object.entries(SETTLE_ROWS)) {
    for (const px of [limit - snap().back + 1, limit, limit + 1, limit + 400]) {
      const settle = fn("fullState")(make(px, false), record, env(1920)).settle;
      assert.deepEqual(settle?.commands, [resize(expectedRelease(px, limit)), SHOW_WORK], `${name}, px ${px}`);
    }
  }
});

test("fullState(tree, raw, env): a px inside 160..limit - back is kept (no resize)", () => {
  const record = { width: 500, left: false, work: true };
  const limit = expectedLimit({ viewport: 1920, left: 0, fontSize: 14 });
  for (const [name, make] of Object.entries(SETTLE_ROWS)) {
    for (const px of [500, 1000, widths().narrow, limit - snap().back]) {
      if (px > limit - snap().back) continue;
      const settle = fn("fullState")(make(px, false), record, env(1920)).settle;
      assert.deepEqual(settle?.commands, [SHOW_WORK], `${name}, px ${px}`);
    }
  }
});

test("fullState(tree, raw, env): a px under 160 is first resized to 160 (ruling m4: resize whenever releaseWidth differs)", () => {
  const record = { width: 500, left: false, work: true };
  const { narrow } = widths();
  for (const [name, make] of Object.entries(SETTLE_ROWS)) {
    for (const px of [100, 44, narrow - 1]) {
      const settle = fn("fullState")(make(px, false), record, env(1920)).settle;
      assert.deepEqual(settle?.commands, [resize(narrow), SHOW_WORK], `${name}, px ${px}`);
    }
  }
});

test("fullState(tree, raw) without env keeps a px as it is, however wide", () => {
  const record = { width: 500, left: true, work: true };
  for (const [name, make] of Object.entries(SETTLE_ROWS)) {
    for (const px of [500, 1800, 5000]) {
      const settle = fn("fullState")(make(px, false), record).settle;
      assert.deepEqual(settle?.commands, [SHOW_WORK, SHOW_LEFT], `${name}, px ${px}`);
    }
  }
});

test("fullState(tree, raw, env): the settle row with no px and the rows with no settle are unchanged by env", () => {
  const record = { width: 500, left: true, work: true };
  const rows = {
    "block hidden, weight, record": [tree({ size: { weight: 1 }, hidden: true, work: false, left: false }), record],
    "block hidden, weight, no record": [tree({ size: { weight: 1 }, hidden: true, work: false, left: false }), null],
    "px, no record (work hidden by the person)": [tree({ width: 5000, work: false }), null],
    "full width on": [fullTree(), record],
  };
  for (const [name, [t, raw]] of Object.entries(rows)) {
    assert.deepEqual(fn("fullState")(t, raw, env(1920)), fn("fullState")(t, raw), name);
  }
  assert.equal(fn("fullState")(tree({ width: 5000, work: false }), null, env(1920)).settle, null);
});

test("fullState(tree, raw, env): a settled wide px with the left sidebar coming back is not over after the settle", () => {
  // Assumption: the settle limit counts the left sidebar the record brings back (as the handle's limit does).
  const record = { width: 500, left: true, work: true };
  for (const [name, make] of Object.entries(SETTLE_ROWS)) {
    for (const px of [1500, 1900, 5000]) {
      const t = make(px, false);
      const settle = fn("fullState")(t, record, env(1920)).settle;
      assert.ok(settle, `${name}, px ${px}: settles`);
      const after = apply(t, settle.commands);
      const node = after.children.find((c) => c.id === "sidebar");
      assert.notEqual(node.hidden, true, `${name}, px ${px}: the left sidebar is back`);
      if (after.children.find((c) => c.id === BLOCK).hidden === true) continue;
      assert.equal(fn("snapState")(after, env(1920)).over, false, `${name}, px ${px}`);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// No snap loop

test("no snap loop: for windows 1100..3840 and fonts 10..20, snap then ⇧⌘M back gives a tree that is not over", () => {
  let snaps = 0;
  for (const viewport of WINDOWS) {
    for (const fontSize of FONTS) {
      for (const cellWidth of [1, 1.25]) {
        for (const left of [true, false]) {
          const e = env(viewport, { fontSize, cellWidth });
          const limit = expectedLimit({ viewport, left: left ? LEFT_PX : 0, fontSize, cellWidth });
          for (const px of [limit + 1, limit + 250, viewport]) {
            const label = `window ${viewport}, font ${fontSize}, cell ${cellWidth}, left ${left}, px ${px}`;
            const t = tree({ width: px, left });
            const s = fn("snapState")(t, e);
            if (limit < widths().narrow) {
              assert.equal(s.over, false, `${label}: limit under narrow`);
              continue;
            }
            assert.equal(s.over, px > limit, label);
            if (!s.over) continue;
            snaps += 1;
            const on = fn("fullOn")(t, { width: s.width });
            const full = apply(t, on.commands);
            assert.equal(fn("fullState")(full, on.record).on, true, `${label}: on`);
            const off = fn("fullOff")(full, on.record);
            const back = apply(full, off.commands);
            assert.equal(fn("snapState")(back, e).over, false, `${label}: over after the way back`);
          }
        }
      }
    }
  }
  assert.ok(snaps > 100, `the sweep snapped ${snaps} times`);
});

test("no snap loop: a handle release anywhere gives a normal tree that is not over", () => {
  const grab = snap().grab;
  for (const viewport of WINDOWS) {
    for (const left of [true, false]) {
      const record = { width: 500, left, work: true };
      const limit = expectedLimit({ viewport, left: left ? LEFT_PX : 0, fontSize: 14 });
      if (limit < widths().narrow) continue;
      const t = fullTree();
      for (let x = 0; x <= viewport; x += 47) {
        const px = fn("edgeRelease")({ x, viewport, limit });
        if (x < grab) { assert.equal(px, null, `window ${viewport}, x ${x}`); continue; }
        assert.equal(px, expectedRelease(viewport - x, limit), `window ${viewport}, x ${x}`);
        const after = apply(t, fn("fullOff")(t, record, { px }).commands);
        assert.equal(fn("snapState")(after, env(viewport)).over, false, `window ${viewport}, left ${left}, x ${x}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Frozen inputs and bad inputs

test("frozen inputs are not mutated", () => {
  const record = deepFreeze({ width: 500, left: true, work: true });
  const normal = tree({ width: limit1920() + 50 });
  const full = fullTree();
  const settling = tree({ width: 5000, work: false, left: false });
  const e = env(1920);
  const prev = Object.freeze({ px: 500, viewport: 1920 });
  const now = Object.freeze({ px: 520, viewport: 1920 });
  const before = structuredClone({ record, normal, full, settling, e, prev, now });

  fn("workMin")(Object.freeze({ fontSize: 14, cellWidth: 1.25 }));
  fn("normalMax")(Object.freeze({ viewport: 1920, left: LEFT_PX, divider: 1, fontSize: 14, cellWidth: 1 }));
  fn("snapState")(normal, e);
  fn("snapState")(full, e);
  fn("dragSeen")(prev, now, 500);
  fn("releaseWidth")(5000, limit1920());
  fn("edgeRelease")(Object.freeze({ x: 700, viewport: 1920, limit: limit1920() }));
  fn("fullOn")(normal, Object.freeze({ width: 900 }));
  fn("fullOff")(full, record, Object.freeze({ px: 700 }));
  fn("fullState")(settling, record, e);
  fn("fullState")(full, record, e);

  assert.deepEqual({ record, normal, full, settling, e, prev, now }, before);
});

test("nothing throws for undefined, null, {}, strings and other bad inputs, and bad inputs never snap", () => {
  const t = tree({ width: 5000 });
  for (const bad of GARBAGE) {
    const label = `input ${String(bad)}`;
    assert.equal(fn("workMin")(bad), expectedWorkMin(), label);
    assert.equal(fn("normalMax")(bad), null, label);
    for (const [a, b] of [[bad, bad], [bad, env(1920)], [t, bad]]) {
      const s = fn("snapState")(a, b);
      assert.equal(s?.over, false, label);
      assert.equal(s?.width, null, label);
    }
    assert.equal(fn("dragSeen")(bad, bad, bad), false, label);
    assert.doesNotThrow(() => fn("releaseWidth")(bad, bad), label);
    assert.doesNotThrow(() => fn("releaseWidth")(bad, limit1920()), label);
    assert.equal(fn("edgeRelease")(bad), null, label);
    assert.doesNotThrow(() => fn("fullOn")(t, bad), label);
    assert.doesNotThrow(() => fn("fullOff")(fullTree(), null, bad), label);
    assert.doesNotThrow(() => fn("fullState")(tree({ width: 5000, work: false }), { width: 500 }, bad), label);
    assert.doesNotThrow(() => fn("fullState")(bad, bad, bad), label);
  }
});
