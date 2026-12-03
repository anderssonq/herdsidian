// AC38 (computed): the action icons and marks reach 3:1 on the row, at rest and on hover; the card and result text reach
// 4.5:1 on the panel fill, in the 8 themes with the glass off and on. The panel and the hover fill are the plan's
// D15 surface: tokens(t).pill over each sidebar surface. WCAG code is written here, not taken from the code under test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import * as lib from "../lib/tokens.js";
import { themeOf } from "./support/themes.js";

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const lum = (c) => {
  const [r, g, b] = rgb(c).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
// "#rrggbbaa" over an opaque "#rrggbb".
const over = (top, under) => {
  const a = parseInt(top.slice(7, 9), 16) / 255;
  const t = rgb(top), u = rgb(under);
  return "#" + t.map((c, i) => Math.round(c * a + u[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
};

const names = readdirSync(new URL("../themes/", import.meta.url)).map((f) => /^hs_(.*)\.json$/.exec(f)?.[1]).filter(Boolean);

// The rows of the sidebar: glass off, the opaque glass sheet over the chrome; glass on, the glass over white and over black.
// rest: the row as drawn. hover: the hover fill. panel: the card and result fill (the same pill over the same sidebar).
const surfaces = (t, glass) => {
  const k = lib.tokens(t);
  const sidebars = glass ? ["#ffffff", "#000000"].map((b) => over(k.glass, b)) : [over(k.glass, t.chrome)];
  return sidebars.map((rest) => ({ rest, hover: over(k.pill, rest), panel: over(k.pill, rest) }));
};

test("there are 8 theme files", () => assert.equal(names.length, 8));

for (const name of names) {
  for (const glass of [false, true]) {
    const label = `hs_${name}, glass ${glass ? "on" : "off"}`;

    test(`AC38 ${label}: muted and foreground reach 3:1 on the row at rest and on the hover fill`, () => {
      const t = themeOf(name, { glass });
      for (const s of surfaces(t, glass)) {
        for (const [token, color] of [["muted", t.muted], ["foreground", t.foreground]]) {
          for (const on of ["rest", "hover"]) assert.ok(ratio(color, s[on]) >= 3, `${token} on ${on}: ${ratio(color, s[on]).toFixed(2)}`);
        }
      }
    });

    test(`AC38 ${label}: changeTokens errorText reaches 3:1 on the hover fill`, () => {
      const t = themeOf(name, { glass });
      const { errorText } = lib.changeTokens(t);
      for (const s of surfaces(t, glass)) assert.ok(ratio(errorText, s.hover) >= 3, `errorText on hover: ${ratio(errorText, s.hover).toFixed(2)}`);
    });

    test(`AC38 ${label}: foreground, errorText and noteText reach 4.5:1 on the panel fill`, () => {
      const t = themeOf(name, { glass });
      const { errorText, noteText } = lib.changeTokens(t);
      for (const s of surfaces(t, glass)) {
        for (const [token, color] of [["foreground", t.foreground], ["errorText", errorText], ["noteText", noteText]]) {
          assert.ok(ratio(color, s.panel) >= 4.5, `${token} on panel: ${ratio(color, s.panel).toFixed(2)}`);
        }
      }
    });

    test(`AC38 ${label}: gitTokens still has exactly the keys errorText and lanes`, () => {
      const t = themeOf(name, { glass });
      assert.deepEqual(Object.keys(lib.gitTokens(t)).sort(), ["errorText", "lanes"]);
    });
  }
}

test("changeTokens has exactly errorText and noteText, and noteText is the foreground", () => {
  for (const name of names) {
    const t = themeOf(name);
    const k = lib.changeTokens(t);
    assert.deepEqual(Object.keys(k).sort(), ["errorText", "noteText"], name);
    assert.equal(k.noteText, t.foreground, name);
  }
});
