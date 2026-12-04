// Who gets the keyboard when the branch list closes (spec .spec/herdsidian-branch-switch-specification.md, ruling R8). A list that
// closes by itself gives it back only while its filter has it: else the next keys of the person, Enter included, would go to an agent.
import { mountGit, fakeRepo, fakeOps, focusRepo, commitsOf, reset, state, findById, walk, settle, during, focused } from "./support/git-kit.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

beforeEach(() => { reset(); state.toasts = []; state.runs = []; });

const COMMITS = commitsOf(`${"1".repeat(40)} <- | first | Ann Lee <ann@example.com>`);
const back = () => state.runs.filter(([name]) => name === "pane.focus");

async function open() {
  fakeOps();
  focused({ pane: "p1" });
  const repo = fakeRepo({ commits: COMMITS, remotes: ["origin"] });
  const m = mountGit();
  for (let i = 0; i < 60 && !findById(m.render(), "git-graph"); i++) await new Promise((resolve) => setTimeout(resolve, 15));
  m.click(findById(m.render(), "git-branch-toggle"), { click_count: 1 });
  const input = walk(findById(m.render(), "git-branches-filter")).find((n) => n.kind === "input").arg;
  focused({ pane: null }); // the filter has the keyboard: no pane has it
  return { m, repo, blur: () => during(m.cx, (c) => input.fire("blur", {}, c)), refocus: () => during(m.cx, (c) => input.fire("focus", {}, c)) };
}
const CLOSES = [
  ["another repo is focused", async ({ m, repo }) => { repo.set({ root: "/work/other" }); focusRepo("/work/other"); await m.apply(); }],
  ["the repo lost its commits", async ({ m, repo }) => { repo.set({ commits: [], head: null, refs: [] }); await m.apply(); }],
  ["the repo cannot be read", async ({ m, repo }) => { repo.set({ fail: ["refs"] }); await m.apply(); }],
  ["another tab shows", async ({ m }) => { during(m.cx, (c) => m.tab.left(c)); }],
];
for (const [why, close] of CLOSES) {
  test(`R8 ${why}: the keyboard goes back to the pane only while the filter has it`, async () => {
    const away = await open();
    away.blur(); // the person clicked into a note or a terminal block
    await close(away);
    await settle();
    assert.equal(findById(away.m.render(), "git-branches"), null, "the list is closed");
    assert.deepEqual(back(), [], "the keyboard stays where the person is");
    reset(); state.runs = [];
    const here = await open();
    here.blur(); here.refocus();
    await close(here);
    await settle();
    assert.deepEqual(back(), [["pane.focus", { pane: "p1" }]], "control: the filter had it");
  });
}

test("R8 a close the person makes gives the keyboard back, also when the click took it from the filter", async () => {
  const s = await open();
  s.blur();
  s.m.click(findById(s.m.render(), "git-branch-toggle"), { click_count: 1 });
  await settle();
  assert.deepEqual(back(), [["pane.focus", { pane: "p1" }]]);
});
