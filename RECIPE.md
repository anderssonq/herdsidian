# Herdsidian

Herdsidian puts an Obsidian vault inside Herdr, in its own layout: the
Graphite Glass look. Sidebars and bars are tinted glass over the blurred
desktop (`window_blur`), and panes are solid cards. Every color comes from the theme, so
each of the eight themes has its own tint. On the left, the spaces and agents
lists show the shortcut to each row. On the right, a Notes sidebar browses,
renders and edits the Markdown notes of an Obsidian vault.

![Herdsidian](preview.png)

## What you see

Left to right:

Root row: `titlebar: "none"`, macOS `traffic_lights` at [16, 13],
`terminal_padding` [10, 6]. The layout has no `status` block.

1. **Sidebar**, 248 px (min 44, max 480, not resizable): a 40 px `brand`
   block (`herdsidian-chrome`, `window_drag`; there is no `sidebar-search` block), `guide-spaces` and
   `guide-agents` stacked with weights 1 and 2 (min 90 each), and a 44 px
   `sidebar-footer` block (`herdsidian-status` with `props: { footer: true }`).
   `herdsidian-chrome` is a clone of Herdr's `workspace-chrome`. The header
   holds, over a neutral top sheen and the dot texture (see Header dots), the inset for the
   traffic lights (84 px on macOS, 14 px elsewhere, 0 on the rail), the Search field
   (`sidebar-search`, 26 px high, radius `RADIUS.card`, `pill` fill, 14 px search icon, "Search"
   in 12.5 px `muted`, and the bound key (`keyHint`, `⌘K` by default) when Key hints is Always;
   a click opens the palette, item 4; a press does not drag the window) and the sidebar toggle
   (`sidebar-toggle`, 28 px). The logo and the name are gone. On the rail the header is the
   toggle alone (on macOS the lights fill it and the Agents list's » unfolds the rail) and Search
   is a 28 px icon button at the top of the Spaces rail (`guide-spaces`, tooltip "Search" with its
   key). A `sidebar-search` block left by a pre-release 1.13 build draws nothing.
   - Footer (one 44 px row, `herdsidian-status` with `footer: true`): the machine icon and
     name (truncates), the Usage pill, then two 28 px icon buttons, Add machine and
     Settings (the `accent` dot shows when an update is ready). The pill shows a ring and the
     main percent of the focused pane's provider (no percent: the provider icon, then the text;
     from 90 % `blocked`). Hover opens the 280 px usage card above it (`anchor("bottom_left")`).
     With Usage off there is no pill. On the rail the footer is the Settings button alone.
   - Header dots: the 40 px header blocks (sidebar brand, Notes
     header and the right sidebar header; the tab row has none) carry a field of tiny dots, strongest at the top and fading out at
     the bottom edge. `header-dots.svg` (2400×40, dots of radius 0.7 every 6 px,
     the fade is an SVG mask) ships in `herdsidian-chrome` and `herdsidian`.
     It is drawn by `headerDots(k, mod, blockX)` in `lib/ui.js`:
     `svg(...)` 2400×40, absolute, top 0, `left(-dotOffset(blockX))`, tinted
     `k.dot`, inside the 40 px block, which clips (`overflow_hidden`). It sits over
     the glass and the top sheen, under the controls. `dotOffset(blockX)` is
     `blockX mod 6`: 0 for the brand (the tab row has no dots, so Notes is the only seam). Notes uses the window width
     (`globalThis.window.viewport_size().width`, in screen px, so divided by Herdr's
     `settings().zoom`, 1 when unknown) minus Notes' own layout width, or 0
     when either is unknown. Notes does not re-render by itself on a window resize, so
     its grid can sit up to 5 px off at this seam until the next render (measured;
     accepted, a seam at Notes is tolerated). At a fractional zoom Herdr rasterizes the
     SVG with a rounded pitch (6.5 px at zoom 1.1, not 6.6), so the seam jumps 2 to 4 px
     there; a mod cannot correct it. Notes draws it only when expanded, not on the rail.
   - Spaces header: 24 px high, `Spaces` (11 px semibold `muted`), then the
     number of spaces (11 px `muted`) and a 22 px `+` button. The hint
     `⌃ 1–9 · ⌥⌘[ ⌥⌘]` is the tooltip of the `Spaces` title (with key hints on).
   - Agents header: "Agents · N" (N = the agents the list shows, archived and sub-agents not
     counted) + `⌥⌘ 1–9 · ⌘[ ⌘]`, and the "Needs you" pill (see "Needs you" below) when an
     agent is blocked, also while the section is folded. In Priority the Needs you, Done, Working
     and Idle sections have no title row: their rows share a 2 px rail in the status color
     (pushed to 3:1 on the surface), 8 px between sections. The rail is a fold button
     (`rail-sec-N`, 6 px to hit, widens to 4 px on hover, tooltip and label "Fold <status>", or "Open <status>" when the section is folded); a folded section
     is one line "<status> · <count> ▸" (`open-sec-N`) that opens it. The fold is in the same store
     as the Pinned and space groups. Pinned, Grouped by space and Archived
     keep their titles. Each of the first 9 agent
     rows shows `⌥⌘N` in 11 px `muted` text, under the status pill or the
     duration.
   - Spaces row (quiet rows): 32 px (28 px for a worktree), radius 8: avatar,
     name (flex 1, truncates), signals on the right. Avatar 20 px, radius 6,
     background the mark color at 20 % (`alpha(mark, 0.2)`), the letter 11 px
     bold in `markLetter(mark, t)`. Signals: ahead/behind pills (h 18, radius 5,
     padding 0 6, 11 px): `↑N` in `ansi2` on `ansi2` at 16 %, `↓N` in `ansi1` on `ansi1`
     at 16 %; the blocked mark (`statusMark`, a triangle) when the space is blocked; on the
     selected row, a branch chip (branch icon and name, 11 px `muted` on `pill`, max 90 px,
     truncates; the space name keeps at least 60 px; no chip when not a repo; not on the rail); and on each of the
     first 9 rows, always, the `⌃N` key cap (h 18, radius 4, 1 px `line` border, 10.5 px
     `muted`; hidden when `keyHints` is off). The row tooltip is
     `<repo> · <branch> · ↑2 ↓1 · ⌃N` (the branch always, the repo only when
     unusual, the parts that do not apply left out). The selected row keeps
     `accentSoft` and medium weight; hover keeps `pill`. Worktree rows are unchanged.
   - Rows (agents): 7 px of vertical padding, radius 8 and a status line
     (11.5 px `muted`; for a blocked agent "Needs you" in `blocked`, weight 500).
     The selected row is an `accent` pill at 18 %. Hover is `foreground` at 6 %.
   - Agent icon tile: 20 px, radius 6, `foreground` at 6 % (10 % on the
     focused row), with the 13 px program icon centered (tinted SVGs in
     `foreground`, pictures as is). No icon: the first letter of the program
     name (11 px semibold `muted`). The status is a `statusMark` badge at
     the tile's bottom-right corner (an 11 px mark inside a 15 px ring of
     `chrome` at right/bottom -5, the same for every status; working turns, blocked is the
     triangle). Sub-agent rows and the wide
     rail (60 px or more) use a 16 px tile with an 11 px icon and no badge
     (their status shows at the right).
   - No border between the lists or above the footer.
2. **Work column**:
   - `herdsidian-tabs` toolbar (the `tabs` block, 38 px, `window_drag`): flat tabs on the
     gutter sheet, with no track behind them. Its background is `gutterColor(t)` (glass on) or
     `t.chrome` (glass off), the same value as the gutter, with no sheen and no dot texture.
     A tab is 28 px high, radius 8, 4 px apart: status mark, program icon, name, key, and the
     close button on the active tab. The active tab is `raised` with a 1 px top highlight and a
     1 px `line` edge; the others are `muted` with no fill, hover is `pill`. Then a new-tab button, a spacer, then
     at the right one 30 px icon
     button (radius `RADIUS.control`, id `sidebar-toggle`, the `panel-right` icon) that
     shows or hides the right sidebar (`layout.toggle` on `herdsidian`), and the window
     buttons. It is lit (`foreground` at 10 %, `foreground` icon) while the sidebar is
     shown, else `muted`. There are no Files or Changes icons and no Changes dot: those
     are tabs of the sidebar. The tooltip is "Right sidebar", with no key (the tab keys are in the
     sidebar's tab tooltips). There is no
     Usage control and no Search box in the toolbar (Usage is in the sidebar footer, Search in
     the sidebar). A 14 px
     program icon leads each tab name (`foreground` on the selected tab,
     `muted` otherwise for tinted SVGs; pictures as is). The tabs shrink and scroll when there are many.
   - The `work-body` block has padding `[2, 4]` (vertical 2, horizontal 4; Herdr takes only `n`
     or `[vertical, horizontal]`). In an 800 px window the pane frame is 758 px high.
   - The active tab's panes as solid cards (radius 8, gap 6, padding 4,
     `lone: true`, background `background`, 1 px hairline border, 1 px
     `accent` border on focus). No shadow.
   - Pane header `herdsidian-pane`: 30 px, 10 px side padding, always shown. It has the agent
     name or terminal title (`foreground`, medium) after a 14 px program icon
     (`muted`), the folder (`muted`), a
     done mark only (a check; working shows the bar), the "Needs you" pill for blocked
     (see "Needs you" below),
     and split, zoom and close buttons on hover.
   - Working bar (`workingBar` in `lib/ui.js`): while a pane's status is
     `working`, a 2 px track along the top edge of the pane header (the card's
     top), inset by `BAR_INSET` = 4 px on each side (half of `PANE_RADIUS` = 8, which equals
     the layout's `radius`): 4 px is where the corner's curve meets the bar's 2 rows, and
     `overflow_hidden` clips to a rectangle, so the bar cannot reach further without
     poking out of the curve. It is
     absolute (no layout space), `accentTrack`, at `top(-1)`: the header's 1 px top
     border pushes `top(0)` one pixel down, so -1 puts the bar right under the card's border.
     On it, an indicator 35 % of the track length (header width minus 2 x 4),
     painted as 3 gradient segments
     (transparent to `accent`, `accent` to `ansi5`, `ansi5` to transparent), looping
     `left` from minus its width to the track length, period 3200 ms, `ease-in-out`
     (it goes there and back). The width comes from `on_size_change`. No yellow: it
     uses the theme's `accent` and ANSI magenta. Done, blocked, idle and plain
     shells show no bar. A working pane has no status mark: the bar says it.
   - Status marks: one shape per status, drawn by `statusMark(t, status, size, surface, mod)` in
     `lib/ui.js` everywhere an agent or tab status shows: working is an open arc (it turns with
     `spin(900)`, the tabs too), blocked is a filled triangle with a "!" in a second layer,
     done is a check, idle is a pause and unknown is a short dash. No status is a round dot.
     The color is pushed per surface to 3:1 (the "!" layer is black or white, 4.5:1 on the
     triangle). Dots that are not a status (unsaved, "N changed", update, machine connection)
     stay.
   - "Needs you": one signal in every place, the words "Needs you", the triangle mark
     (`statusMark(t, "blocked", ...)`) and the `blockedSoft` tint.
     `needsPill(t, k, surface, mod, label = "Needs you")` is the pill: h 18, radius 5,
     padding 0 7, gap 5, `blockedSoft` background, no border, 11 px weight 500
     `blocked` text, an 11 px triangle first. Used by the pane header, the Agents header and
     the palette's agent row. Agent rows in the list draw no pill: they show the triangle
     mark. Blocked reads without color, by the triangle shape.
   - The Agents header pill (`guide-agents`): the blocked agents are a pill, a button: "Needs you",
     or "Needs you · N" when N is more than 1 (N counts the blocked agents `⌘J` can reach), with a
     `⌘J` key cap. A click does what
     `⌘J` does: it focuses the next blocked agent (`guide-agents.next-blocked`, after the
     focused one, wrapping), and does not fold the header. Tooltip "Go to the blocked agent".
     On the rail a 28 px triangle button at the top of the list does the same.
   - There is no second right column. Files and Changes are tabs of the right sidebar
     (item 3); the layout has no `panel` column. `mods/herdsidian-tabs/sidebar.js` and
     `lib/sidebar.js` turn `herdsidian-tabs.files`/`.changes`/`.git`/`.notes` into
     `layout.show`/`layout.hide` of the `herdsidian` block plus the selected tab.
   - There is no status bar. The machine is in the footer, the branch on the selected space's
     row, the agent count in the Agents header and the "Needs you" pill beside it. The
     **Usage** pill (footer, see item 1) shows one provider: the focused pane's. Hover opens
     a 280 px card above the footer with every provider, the focused one first and tagged
     "focused pane", and opencode's 7-day cost, Kiro's and Grok's monthly use. From 90 % the
     ring and the percent use `blocked`, and the card shows the blocked mark. The theme name is not
     here (it lives in Settings). `⇧⌘P` still opens commands.
3. **Right sidebar** (the `herdsidian` block), 380 px (min 44, max 10000, `window_drag`), hidden until
   `⇧⌘O`, `⇧⌘E`, `⇧⌘G` or `⇧⌘H`. Same glass as the left sidebar. Header 40 px with a
   segmented control of four equal tabs, **Notes · Files · Changes · Git**, then the
   collapse button. Each tab's tooltip carries its key ("Notes  ⇧⌘O", none when Key hints
   is Off). The Changes tab shows a count badge when there are changes. The chosen
   tab is remembered (stored in `shared("herdsidian.sidebar")` and kept across restarts, default Notes; a stored `settings` reads as Notes).
   The rail (44 px) shows one icon per tab.
   The key of the tab already shown hides the sidebar. The palette row "Right sidebar tab"
   cycles the tabs.
   Hide tabs: `⌘K` → Settings → **Sidebar tabs** (Shown / Hidden; at least one stays shown).
   The list is `shared("herdsidian.sidebar-hidden")`, a bare array of tab ids written by the
   palette copy; every reader resolves it with `resolveSidebar`. A hidden tab is not drawn,
   has no rail icon and no key; hiding the current tab selects the first shown one.
   Welcome and What's new: the toolbar copy opens a window once per install (welcome) and once
   per update (notes since `lastSeen`), from `shared("herdsidian.release")` =
   `{ welcomed, lastSeen }`. `⌘K` → Settings → **Help** opens both again.
   `max` is 10000, so full width fits (Herdr clamps a size above `max` to `max`). A drag of the
   edge past the work column's limit snaps to full width at the release. Full width (`⇧⌘M`, the header button, Settings → Layout) hides the
   `sidebar` and `work` blocks and gives the right sidebar the width; see "How it behaves".
   The layout root also has a floating `herdsidian-router` copy of `herdsidian-tabs`
   (`router: true`): it stays alive while `work` is hidden and does the always-on jobs there,
   because the toolbar lives inside `work`. Switching tabs animates: the selected pill slides 180 ms
   `ease-out` (`left` and `width`), and the new tab's body fades in and slides 8 px over
   160 ms `ease-out`. The active pill of the pane tab bar slides 180 ms `ease-out`.
   Drag a segment to reorder the four tabs; the keys follow the tab. Right-click a segment:
   **Open below** shows a second tab under the top one, with a draggable divider; **Close
   below** removes it.
   - **Files tab**: the file tree and preview, code moved from Herdr's `files` mod into
     `files-view.js` and `files-tree.js` (a mod cannot host another mod's view). The folder
     path is a 30 px `muted` line under the tabs.
   - **Changes tab**: our own list from `git status --porcelain=v1 -z` and `git diff
     --numstat` for the repo shown (the focused pane's, or the picked worktree): path, +N in `ansi2`, −N in `ansi1`, rows
     28 px. A click opens the file's diff in the tab (split from 520 px, unified below), with file
     tabs. It has no prompt card and reads no session file.
   - **Worktree bar** (`worktrees-view.js`): 28 px between the tabs and the body, once in a split,
     only with two or more worktrees and Files, Changes or Git shown. Branch icon, branch, folder or
     "following the pane", "N changed" with a 6 px dot, chevron. Picked: `selectTokens` fill and text,
     and a button that follows the pane again. The list opens inline, 6 rows of 28 px, then it scrolls.
   - **Git tab**: the repo shown (the focused pane's, or the picked worktree). The branch line opens
     the branch list inline (filter, 9 rows of 26 px, then it scrolls; 50 rows at most). Then the history (300 commits per page,
     **Load more**), a commit's detail and diff, and one 44 px row of buttons, icon over name: Fetch, Pull, Push, Branch,
     Stash and Pop. The next one needed (Pull when behind, Push when ahead or not published, else Fetch)
     has its count and the `selectTokens` fill. Every write but Fetch asks in a confirm inside the panel and re-checks
     the repo before it runs. Pull is fast-forward only; Push never forces. A remote repo on
     Windows has no network actions in v1. See the `herdsidian` disclosure.
   - **Settings** are in ⌘K → Settings, not in the sidebar: **Theme** (four family rows,
     Carbon, Midnight, Catppuccin and Nord, each showing its dark and light half; a row runs
     `app.theme` for `hs_<family>` and `hs_<family>_light`, so both halves are set; one
     appearance row opens Herdr Settings → Look, because a mod cannot set light or dark),
     **General** (Key hints: Always / On hover / Off; "On hover" because a mod cannot see
     modifier keys while a terminal has the keyboard) and **Layout** (Right sidebar with no
     key cap, its tab, Sidebar width, Usage in the sidebar footer On / Off).
   - **Notes tab** (below).
   - Header (Notes tab) with the dot texture (expanded only): vault folder name (semibold), then 28 px
     icon buttons: search, new note, choose vault, collapse (`panel-right`).
   - No vault yet: the title is "Notes", the search button is hidden, and the
     body reads "Choose a folder of Markdown notes, or create an empty one to
     start. An Obsidian vault works too; Obsidian is not needed." above a
     `solid` "Choose a vault" button (`pickFolder`). The graph section is not
     shown until a vault is chosen.
   - Search box (when open): 30 px, radius 8, no border, `foreground` at 6 % fill.
   - Tree rows 28 px, radius 7, 16 px indent per level: chevron + a 16 px
     folder icon (`accent`, filled body), or a file icon and the note's name
     without `.md`. The selected note is an `accent` pill at 18 %, with an
     `accent` file icon.
   - Note view: back arrow, note name and its path (10.5 px `muted`), a copy
     button (`copy.svg`, copies `<vault>/<note>`, toast "Path copied"); a bar
     with `Read` / `Edit` pills (22 px, radius 5), `⌘E` cap, a 7 px `working`
     dot when there are unsaved changes, `Save` and `⌘S` cap.
   - Rail (width under 160 px): expand, search and new-note icons in a column.
   - Graph section at the bottom: a header with a hide toggle, a `1 | 2` hops
     pill, "+N more" when nodes were cut, and a fit button. The body is the
     local graph of the open note (or the first context note): up to 40 nodes,
     edges and the center node. Hop-2 labels show
     on hover or at zoom 1.5 or more.
   - Agent context block: the focused agent's label, its linked notes (chips
     with unlink), faded suggestions (one click pins), "Add current note", a
     picker (`Find a note to link…`, which also holds "Add current note ⌘L") and the
     **Send to agent** button: `+ Add note` (raised, h 28) on the left, Send on the
     right (h 28, `solid` background, `solid_foreground` weight 600, a `⌘↵` key cap).
     Disabled, it is a muted pill with the reason as its tooltip.
   - The graph folds to its 32 px header ("Graph · N notes · folded while reading")
     while a note is open; back at the tree it returns to the person's own choice.
     The fold is not saved; `graph.hidden` stays the explicit setting.
4. **The ⌘K palette**, a popup (`mod.json` `overlay`: `kind: "popup"`, `at: "top"`,
   `offset: 40`, `width: 680`, `frame: "none"`). It is the `herdsidian` mod started a
   second time with `props().overlay` set. The card is 680 px wide, radius 14 (`RADIUS.overlay`), padding 16,
   the opaque theme `popover` color, a 1 px `line` border. Its height fits the content.
   - Header: a 14 px search icon and the search field (placeholder "Search notes, agents
     and commands…"), then the tabs All / Notes / Agents / Commands / Settings (24 px, radius 6;
     the active one `accentSoft` with `foreground` text, the others `muted`). With no
     vault there is no Notes tab.
   - Top hit (text typed, All tab): a 56 px row. The title is 14 px semibold
     `foreground`. A note's second line is 12 px `muted`:
     "<folders> · linked to <space> · edited <time>", with empty parts left out. An
     agent's is "<space> · <title>". The row ends with "Open ↵".
   - Sections Agents, Notes and Commands (title 11 px semibold `muted`), rows 32 px,
     radius 8, the selected one `accentSoft`. All shows at most 4 agents, 6 notes and
     4 commands (the Top hit is not repeated). A single tab shows up to 50, in a list
     that scrolls past 320 px.
   - Agent row: the `statusMark`, the program icon (else its name), the space name, "— <title>"
     in `muted` (cut with an ellipsis), the "Needs you" pill for a blocked agent, and a
     `⌥⌘N` key cap when it is right (see How it behaves). Note row: the name and
     "— <top folder>". Command row: the label and its key cap.
   - Preview (`⇥`): under the list, the first 2,048 characters of the note, read-only,
     rendered as Markdown, 200 px high.
   - Footer: key caps "↵ Open" (Focus on an agent, Run on a command), "⌘↵ Send to
     agent", "⇥ Preview" and "esc Close". A key that does nothing for the selected row
     is `muted` at half opacity, with the reason as a tooltip.
   - Lines in `muted` 12 px: "Loading notes…", "No agents running", "No matches for
     "<text>"", and "Open Notes once (⇧⌘O) to choose a vault". Errors are `blocked`.

Look (layout root):
- Theme `hs_carbon` (default): background `#181818`, foreground
  `#d6d6dd`, selection `#345e8c`, accent `#4c9df3`, canvas `#0e0e0e`, chrome
  `#121212`, border `#2a2a2a`, ANSI red `#f14c4c`, green `#3fbf8f`, yellow
  `#e5b95c`, blue `#4c9df3`.
- Window glass (on by default; ⌘K → Settings → General → Window glass turns
  it off and on). On: root `background` `"#00000000"`, `"window_blur": true`
  and `"colors": { "background": "#00000000" }`. Herdr paints the theme
  `background` under the whole window, so without that override nothing
  shows through. Off (the matte look): the root is plain `"chrome"`, with no
  `colors.background`. Either way the terminals draw on the pane frame: pane
  `background` `surface` and `terminal_opacity` 0, so they stay solid and
  keep one color when the switch changes (a
  custom `colors.background`, pane frame `background` or `terminal_opacity`
  in a clone is replaced by the switch). A layout saved by the first switch
  (theme gradient root, pane `background` `background`, `terminal_opacity` 1)
  still works and moves to the new values on the next change.
  `window_blur` stays true when off: macOS sets the blur up when the window
  opens, and the opaque background hides it, so turning the glass back on
  needs no restart. `lib/glass.js` (`isGlass`, `withGlass`)
  makes the change; the palette writes the layout file (never `layout.set`,
  which resets the person's clicks: theme pick, sizes, hidden sidebars).
- `work-body` (the row around the panes) is the gutter: the 4-6 px around
  the panes. Glass off, and in the shipped file, its `background` is
  `chrome`. Glass on, it is the sidebar's glass sheet for the theme, so the
  gutter and the sidebar look like one sheet. A theme name in the layout
  cannot carry alpha, so the sheet is written as a full hex (`#15191dd6` for
  `hs_carbon`): the glass switch writes it, and `herdsidian-tabs` rewrites it
  when the theme changes (`keepGutter`, 800 ms after the theme settles, and again when the gutter
  that `layout()` shows changes; it
  writes the layout file, compare-and-swap, never `layout.set`). The rules
  live in `lib/glass.js` (`gutterColor`, `withGutter`, `gutterOf`,
  `flipGlass`, `syncGutter`), copied to `mods/herdsidian` and `mods/herdsidian-tabs`. A
  gutter is any node with its own `background` and a pane block as a direct
  child; a clone that removes that `background` gets none.
- Mods never read the theme `background` as a color while the glass is on
  (it is clear): the pane header, the "!" mark and the actions input use
  `surface`, and `isLight` falls back to `canvas` when `background` is clear.
- The glass is painted by the mods: sidebars and Notes use `chrome`, the
  tab row takes the same `chrome` sheet (`k.glass` with the glass on, `t.chrome` with it off;
  the gutter color is the same value), each with 5 % of `accent` mixed in
  (`glass` in `lib/tokens.js`). Glass off, the sheet is
  opaque. Glass on, the sheet takes the lowest opacity from 70 % up, in 1 %
  steps, that keeps `foreground` and `muted` at 4.5:1 on the sheet over a
  pure white and a pure black desktop, and stays opaque when no step does:

  | Theme | Chrome sheet (sidebars, tab row, gutter) |
  |---|---|
  | `hs_carbon` | 84 % |
  | `hs_carbon_light` | 94 % |
  | `hs_catppuccin` | 79 % |
  | `hs_catppuccin_light` | 98 % |
  | `hs_midnight` | 83 % |
  | `hs_midnight_light` | opaque |
  | `hs_nord` | 89 % |
  | `hs_nord_light` | 89 % |

  So the light themes show little or no desktop: their `muted` is close to
  4.5:1 on the bare theme color already. An opaque sheet does not raise the
  contrast: `hs_midnight_light` keeps `muted` at 4.4:1 on the chrome sheet (sidebars and
  tab row), glass on or off; the other themes reach 4.5:1 or more there. The avatar letter (`markLetter`) and
  the agent badge ring are tuned
  against an opaque `chrome`, so over a wallpaper far from the theme the
  letter can drop below 4.5:1 and the ring shows as a faint edge.
- Pane border and root divider: the theme's `border` color (a token name, so
  light themes get a visible edge). Pane focus: `accent`.
- `ui_font`: `.AppleSystemUIFont` (the macOS system font).

## How it behaves

- **Images in notes (Read mode).** `note-images.js` (pure) finds the embeds and cuts the note into
  text views and image blocks, in source order: every text part is its own selectable
  `TextView`, so a selection stops at an image. A note with no embed keeps today's single
  view. `images-main.js` loads the images in the background (four at a time, 50 per note, the
  rest behind "Show image"): `image-io.js` finds the file in the vault with one shell step
  (`locate`), copies it into `~/.config/herdr-app/herdsidian-cache/images/` and reads its first
  bytes, and `image-size.js` takes the size from them. The cache is under the app home and
  not under `mods/` because `image()` takes a path relative to the app home and nothing is
  written under `mods/` at run time. The copy is named from the file's path, size and
  modified time, so a changed file gets a new name and `image()` (which caches by path) draws
  the new bytes; the old copy waits for cleanup (200 MB, oldest used first). A copy is
  removed only by `exec("/bin/rm", ["-f", "--", <path>])` in `image-io.js` on a name that
  matches the cache pattern; `fs.unlink` is not used because on a link it deletes the target.
  GIF and WebP animate; EXIF orientation 5 to 8 swaps the box's width and height because
  Herdr rotates them itself.
- **Full width.** `⇧⌘M` (`herdsidian.full`, a toggle; `herdsidian.full-off` only leaves) hides
  `sidebar` and `work` and resizes the right sidebar to the weight that fills the window. The
  shared key `herdsidian.sidebar-full` = `{ width, left, work }` holds only what to restore;
  "on" is read from the layout. A drag that would squash the work column snaps into full
  width, and a handle at the edge drags back out. The settle rule: if the layout is left
  with `work` hidden by something else, the router copy restores the record, and the window is
  never left empty. **Collapse to rail** in full width ends it and collapses to the rail.
  Agent notices still show (the toast passes `work` visibility to `watched`), and **Go to agent**
  runs `herdsidian.full-off` first. In full width `⌘J` and `⌥⌘1-9` do nothing: the Agents list is hidden.
- Agent statuses are Herdr's own (`guide-agents` is a clone of `agents`):
  working arc (it turns), blocked triangle, done check, idle pause (two bars, in the
  theme's `idle`) and a dash for unknown. Agent rows draw no "Needs you" pill, only the mark; the pill is in the
  Agents header.
- `⌥⌘N` focuses the N-th agent of the list as shown (pinned first, then the
  sort order). Numbers follow the whole list, so folding a group hides rows
  but keeps the numbering.
- `⌘K` opens the Herdsidian palette (`mod.open:herdsidian`), the same as the Search field
  of the sidebar (the `sidebar-search` field in the `herdsidian-chrome` brand row, which runs `mod.open` on `herdsidian`; on the rail the Spaces rail button; the toolbar has no Search). `⌘K` again closes it. The shipped `picker` stays on the person's own key.
- The palette:
  - Target: the agent focused when the palette opened (`pickAgent`: the focused agent,
    else the remembered agent of the shown space). It is fixed at open. Moving over
    other rows does not change it.
  - Search: notes use `matchNotes` (the name contains the text, case ignored) and are
    ranked: name equals the text, starts with it, a word starts with it (after a
    space, `-`, `_` or `.`), contains it. Ties: notes linked to the target space,
    then the shorter name, then the path A to Z. Agents match on program, space or tab
    name (ranked the same way), then on title alone. Commands match on their label.
    No fuzzy matching.
  - Top hit: the best-ranked first row of any kind, only for a non-empty query on All.
    A note's "edited" time is one `stat` per top-hit path, run off render.
  - Empty query: no Top hit. All shows the agents, the target space's context notes
    (none if empty) and the commands. A single Notes tab lists the context notes, then
    the other notes A to Z.
  - Keys: `↑` `↓` move over the rows, across sections, wrapping. A click acts like `↵`.
    Hover does not select. `Esc` and a click outside close it. Herdr handles `Esc` and
    calls the copy's `close()` hook; nothing runs.
  - `↵` on a note: Notes is shown (`layout.show`) and opens it through its own `open()`,
    so a note with unsaved changes asks first. `↵` on an agent: `pane.focus` (else
    `agent.focus`). `↵` on a command: it runs, and the palette closes.
  - `⌘↵` on a note: it pastes that one path, with the same text rules as Send to agent
    (`deliveryText`: `@path` for Claude Code, the plain path for others, double quotes
    around spaces, one line). Order: the note must still exist (`stat`; else the toast
    "Note not found: <name>"), the text goes to the clipboard, `pane.focus` moves to the
    agent, 50 ms later it pastes only if `focused()` is that terminal, then the toast
    ("Pasted into <agent>. Review and press Enter." or "Copied. Press ⌘V in the
    agent."), then the palette closes. It never presses Enter. The clipboard keeps the
    path. A second `⌘↵` while one runs does nothing. It does nothing, and the footer
    says why, with no agent focused, a remote space, no vault or a row that is not a
    note (the `canSend` reasons).
  - `⇥` on a note toggles the preview. On other rows it does nothing.
  - Commands: "Link note to current agent…" (with a vault and a space), "New <agent> in
    <space>" (`tab.new` with the first installed `knownAgents()` entry, no task, no
    key), "Show Notes" / "Hide Notes" (`herdsidian-tabs.notes`, `⇧⌘O`), "Choose vault…" (only with no
    vault) and "All Herdr commands…" (`app.palette`, `⇧⌘P`). Only Herdsidian's own
    commands are listed. There is no "New agent" key: `⌘N` is Herdr's `space.new`.
  - Key hints come only from `keys()`: the `layout:<name>` section first, then
    `global`. A row with no real key shows none. An agent's `⌥⌘N` shows only when the
    layout has `guide-agents`, the agent's address is the Nth of `guide-agents.order`
    (N up to 9), and `guide-agents.focus-N` is bound.
  - Link mode: the command turns the field into "Find a note to link to <space>…",
    with a "Link to <space>" chip and only the Notes tab. `↵` runs the same
    `saveContext` as `⌘L`, bumps `herdsidian.context-rev` so Notes reloads the file,
    toasts "Linked <note> to <space>." and closes.
  - No vault: no Notes tab, no Link command, "Choose vault…" is offered, agents and
    commands work, and the line "Open Notes once (⇧⌘O) to choose a vault" shows. The
    vault comes from `herdsidian.vault`, which Notes publishes, so Notes must have
    started once.
  - Loading: agents and commands show at once. Notes show "Loading notes…" until the
    `find` returns; a failed `find` shows its error in that section only.
- Notes:
  - Click a folder to fold or unfold it. Click a note to read it.
  - Search filters every note in the vault by name (up to 200 hits, with the
    folder beside each).
  - Read mode renders Markdown. Frontmatter shows as a `yaml` code block.
    `[[note]]`, `[[note|alias]]` and `[[note#heading]]` become links that
    open the note: same folder first, then a path ending in it, then any
    note with that name. `http(s)` and `mailto` links open with `open`
    (macOS) or `xdg-open`.
  - Edit mode: Markdown editor, soft wrap, no line numbers.
  - Save (`⌘S` or the button) writes only if the file still has the text it
    had when opened. If not: a red banner "Changed outside Herdr since you
    opened it." with Reload and Overwrite.
  - Leaving a note with unsaved changes (back, another note, a wikilink)
    asks Save / Discard / Cancel.
  - Changes on disk (Obsidian, git) refresh the tree; the open note takes
    the new text when it has no unsaved edits. Writes under `.obsidian`,
    `.git`, `.trash` and `node_modules` are ignored.
  - New note: an inline name row at the top of Notes, with the target folder and the
    placeholder `Untitled`. An empty name gives `Untitled.md` (or `Untitled N.md`) in that
    folder, opened in Edit. A typed name is trimmed and gets `.md` unless it already ends in
    `.md`. `:` is refused in names; the reason shows under the input and nothing is written.
  - Collapse: resizes the block to 44 px and remembers the width it had.
  - Graph: built from `[[wikilinks]]` (and note embeds) found by `awk`, with
    backlinks derived. The center is the open note, else the first context
    note. 1 or 2 hops, at most 40 nodes (hop 1 before hop 2, the more
    connected first); the rest shows as "+N more". Drag pans, the wheel zooms
    (0.5 to 2), a click on a node opens the note. Hide state and hops are kept
    in `localStorage` (`graph.hidden`, `graph.hops`).
  - Context: notes link to the space, with per-agent extras. `⌘L` links the
    open note, or opens the picker when no note is open. A note's frontmatter
    key `herdsidian: <path or list>` auto-links it when the agent's folder is
    that path or inside it (`~` is expanded). Suggestions (space or repo name,
    recent notes, alias or tag match; at most 6) are faded; one click pins.
  - Links live in `${XDG_STATE_HOME:-~/.local/state}/herdsidian/context.json`,
    machine-local and not in the vault (ADR-0002). Unknown keys in the file
    are kept on write.
  - Send to agent: pastes paths and never presses Enter. Claude Code gets
    `@path`, other agents the plain path; a path with spaces is in double
    quotes. At most 600 characters (the `@` and quotes count), center note
    first, then the agent's pins, the space's notes, then auto links. "+N not
    sent" counts what did not fit. The text stays on the clipboard. If the
    paste fails, it only copies and the notice says "press ⌘V". Disabled for
    remote spaces.

## Built from

- Files: `layouts/herdsidian.json` (its root `"preview"` is
  `layouts/herdsidian.svg`, the picture in Settings → Look: copy it too),
  `themes/hs_carbon.json` (the layout's
  `"theme"`: copy it too, or the theme doesn't resolve),
  `themes/hs_midnight.json` (Tokyo Night: background `#1a1b26`,
  foreground `#c0caf5`, accent `#7aa2f7`),
  `themes/hs_catppuccin.json` (Catppuccin Mocha: background `#1e1e2e`,
  foreground `#cdd6f4`, accent `#cba6f7`), `themes/hs_nord.json`
  (Nord: background `#2e3440`, foreground `#d8dee9`, accent `#88c0d0`) and
  their light versions `themes/hs_carbon_light.json` (VS Code Light Modern
  style: background `#ffffff`, foreground `#3b3b3b`, accent `#005fb8`),
  `themes/hs_midnight_light.json` (Tokyo Night Day: background `#e1e2e7`,
  foreground `#3760bf`, accent `#2563d0`, muted `#47569a`; `ring` and `solid`
  stay `#2e7de9`),
  `themes/hs_catppuccin_light.json` (Catppuccin Latte: background `#eff1f5`,
  foreground `#4c4f69`, accent `#8839ef`) and `themes/hs_nord_light.json`
  (Nord Snow Storm: background `#eceff4`, foreground `#2e3440`, accent
  `#5e81ac`) as alternatives in Settings → Look, the eight mods, `lib/tokens.js`, and
  `keys.json` to merge into the person's.
- Themes: Nord's `chrome`, `muted` and `blocked` were adjusted so text and
  marks pass contrast on the glass. `idle` is lighter in the four dark themes so
  the idle mark reads on the selected row. The ANSI colors are untouched.
- Light themes: `working`, `blocked` and `done` use the darker shades of each
  palette so the marks read on a light background (3:1 on `chrome`). Latte has
  no dark enough yellow or green: `working` is its yellow darkened to
  `#b8740f` and `done` is its teal `#179299`. Tokyo Night Day `blocked` is its
  `red1` `#c64343`. Nord has no official light
  variant: `hs_nord_light` reverses the palette (Snow Storm background, Polar
  Night text) and darkens the Aurora green and yellow and the Frost cyan in
  its ANSI colors so terminal text stays readable.
- Layout: a clone of Herdr's `main` with the root look above, `spaces` →
  `guide-spaces`, `agents` → `guide-agents`, `tabs` → `herdsidian-tabs`, the
  pane header → `herdsidian-pane`, `workspace-status` → `herdsidian-status`,
  and a last root child
  `{ "id": "herdsidian", "type": "block", "hidden": true, "size": { "px": 380 },
  "min": 44, "max": 10000, "window_drag": true, "content": { "mod": "herdsidian" } }`. The root also
  sets `"toast": "herdsidian-toast"` and a `floating` entry, `herdsidian-router` (the
  `herdsidian-tabs` mod with `props.router`), so full width keeps a live toolbar copy while
  `work` is hidden. Copy the layout file again when you update from before 1.5.0.
- The eight mods:

  | Mod | Role |
  |---|---|
  | `herdsidian` | The right sidebar: Notes, Files, Changes and Git tabs, and the ⌘K palette (with Settings). |
  | `herdsidian-chrome` | Sidebar header (hide button over the top sheen) and footer. Clone of `workspace-chrome`. |
  | `guide-spaces` | Spaces list with `⌃N` hints. Clone of `spaces`. |
  | `guide-agents` | Agents list with `⌥⌘N` hints. Clone of `agents`. |
  | `herdsidian-tabs` | The toolbar, with the sidebar toggle. Clone of `tabs`. |
  | `herdsidian-pane` | The pane header. Clone of `pane`. |
  | `herdsidian-status` | The sidebar footer (machine, Usage pill, Add machine, Settings). Clone of `workspace-status`. |
  | `herdsidian-toast` | Notifications as agent cards at the top right next to the right sidebar: sticky "needs you", login and error cards (an X at the far left closes them; Go to agent / Copy inline at the right; one 60 px row each), timed cards with a timer line paused on hover and while Herdr is inactive, up to three plus "+N more", the same agent or machine replaces in place. Replaces `toast` (layout root `"toast"`). |

  The Files tab is the code of Herdr's `files` mod, moved into `herdsidian` (`files-view.js`,
  `files-tree.js`); there is no `herdsidian-files` mod.

- `guide-agents` stores the shown list in `this.order` and reads
  `nextCommand()` for `focus-N`. After each order change it publishes the first 9
  addresses as `guide-agents.order`, for the palette's `⌥⌘N` hints.
- `herdsidian`: `main.js` (the View), `notes.js` (pure helpers: `render`,
  `resolve`, `linkTarget`, `hidden`, `base`, `HIDDEN`, `WIKILINK` (the one wikilink
  pattern, also read by the graph), `isFileEmbed`, `mapProse`; wikilinks inside code
  (fenced blocks, inline spans) are ignored; tested by `tests/notes.test.js`),
  and these further files:
  - `graph.js` (pure): the `awk` program and its output parser, `buildIndex`,
    `updateIndex`, `neighborhood` (cap `MAX_NODES` = 40), `layout`,
    `toScreen`, `zoomAt` (`ZOOM` 0.5 to 2), `sectionMessage`, `missingRaw`,
    `placeLabels`, `fitLabel`, `estimateWidth`, `LABEL`. Labels are placed by
    priority, hidden when they would overlap, and cut at 90 px with an
    ellipsis. Tested by
    `tests/graph.test.js`.
  - `context.js` (pure): `parseContext`, `serializeContext`, `change`,
    `findEntry`, `autoLinks`, `contextNotes`, `suggest`, `deliveryText`
    (`MAX_SEND_CHARS` = 600), `sendOrder`, `emptyDoc`, `pickAgent`, `canSend`. Tested by
    `tests/context.test.js`.
  - `io.js`: the Herdr side of both. `stateDir`, `loadContext`, `saveContext`
    (retries on a stale snapshot), `indexNotes` (one `awk` call per chunk of
    1,000 files), `listNotes` (one `find`, `MAX_NOTES` = 5000; gives `{ notes, total,
    truncated }`), `allNotes` (its `notes`), `capNotice` (the notice text when capped,
    shown in the Notes panel), `backoffMs` (watch retry wait, 1 s doubling to 30 s),
    `afterOutage` (true on the first watch success after failures: clear the error, reload all),
    `underVault` (whether a reported path is the vault or inside it),
    `touches` (whether a watcher batch may have changed a note), `noteTime` (`stat -f %m`
    through `exec`, then `stat -c %Y` if that gives no time) and `gitTop`
    (`git rev-parse --show-toplevel`).
  - `graph-view.js`: the Graph section and the Agent context block.
  - The palette, five files:
    - `palette.js` (pure): `tier`, `rankNotes`, `rankNotesTiered`, `spaceWhere`, `rankAgents`, `rankCommands`,
      `agentHint`, `commandList`, `scene`, `buildList`,
      `relativeTime`, `breadcrumb`, `topMeta`, `sendState`, `footer`, `visibleWindow`,
      `autoFromIndex`, `autoMeta`, `isFreshRequest`. Limits: 4 agents, 6 notes, 4
      commands, 50 in a single tab. Tested by `tests/palette.test.js`.
    - `send.js` (pure): the one paste sequence of Send to agent, used by Notes and the
      palette. `sendText`, `sendToasts`, `PASTE_WAIT_MS` = 50. Tested by
      `tests/send.test.js`.
    - `palette-main.js`: the `Palette` controller (state, keys, actions). Notes
      creates it in `init` when `props().overlay` is set.
    - `palette-view.js`: `paletteCard`, the card as a function of a plain model.
  - The tree's right-click actions, six files:
    - `actions.js` (pure): `MENU`, `ACTION_KEY` (`herdsidian.vault-action`), `menuItems`,
      `placeMenu`, `validateName`, `noteFileName`, `takenName`, `nextUntitled`, `safeRel`,
      `movePath`, `movedState`, `removedState`, `pendingAction`, `folderCounts`,
      `deleteDetail`, `resultMessage`. Tested by `tests/actions.test.js`.
    - `refs.js` (pure): reads links as `render()` and `follow()` do and rewrites them after
      a rename. `indexFiles`, `findAttachment`, `buildRewrite`, `rewriteNote`, `utf8Length`.
      Tested by `tests/refs.test.js`.
    - `vault-io.js`: the disk side. `listNames`, `exists`, `countFolder`, `snapshotFiles`,
      `makeFolder`, `makeNote`, `moveItem`, `moveSameItem`, `trashItem`. Paths go as
      arguments, never in a shell string.
    - `ref-update.js`: `updateReferences` writes the link changes to the other notes after
      the move, one note at a time with `writeTextFile`.
    - `actions-view.js`: `VaultSurface`, the menu, the name prompt and the delete
      confirmation, each an overlay copy of `herdsidian`.
    - `actions-main.js`: `VaultActions`, the Notes side that does the work.
  - The Changes tab, files kept pure (no `herdr`, `gpui-kit` or `gpui-base` import):
    `diff.js` (hunk parser and line pairing) and `diff-pane.js` (the state of one open diff,
    shared with the Git tab). `diff-view.js` draws
    the per-file diff and keeps no state; `changes.js` and `changes-view.js` hold the list.
    The diff is split from 520 px of sidebar width, unified below; its colors come from
    `diffTokens` in `lib/tokens.js` (theme red and green, no syntax colors). Keys `[`, `]`,
    `s` and `Esc` work after a click in the diff.
  - The text selection of a diff: `diff-select.js` (pure: the drag by character, the copy and send texts), kept in `DiffPane`;
    `diff-view.js` has the pointer handlers on `diff-code` and the keys, and measures the width of a character with hidden rulers. Colors: `textSelectTokens`.
  - The Git tab, files kept pure: `git-log.js` (argument builders and parsers), `git-lanes.js`
    (the graph lane layout), `git-model.js` (the view model) and `git-actions.js` (the
    command builders, the disabled reasons, the confirm texts and the result text).
    `git-run.js` (the snapshot read and `ActionGate`, the one place a write runs). `git-graph-view.js`, `git-detail-view.js` and `git-card-view.js`
    draw the graph, the commit detail and the confirm card, and `git-branches-view.js` the branch list; `git-view.js` holds the tab.
    `git-lock.js` is the write lock, shared by `ActionGate` and `ChangesGate`.
  - The Changes actions (Stage, Unstage, Discard), files kept pure: `changes-actions.js` (the
    row states, the command builders, the disabled reasons and the texts) and `changes-gate.js`
    (`ChangesGate`, the one place a Changes write runs). `changes-actions-view.js` draws the
    stage marks and the icon buttons; `changes-view.js` holds the tab and the confirm card.
  - The Changes tab in two columns (full width), `changes-ide.js` (pure: the rules, from a
    tab width of 760 px) and `changes-ide-view.js` (the frame, the card's band, the placeholder
    and the selected-row mark; no state, `changes-view.js` owns it).
  - Tests for the Herdr-side additions are in `tests/io.test.js` (`allNotes`,
      `listNotes`, `noteTime`, `backoffMs`, `afterOutage`, `underVault`, `touches`) and `tests/lint.test.js` (the new rules).
  From `herdr`: `exec` (`sh` to list a folder and to read `XDG_STATE_HOME`,
  `find` for every note, `awk`, `git`, `open` for web links), `readTextFile`,
  `writeTextFile(path, text, expected)` for conflict-safe saves,
  `watchFolder`, `pickFolder`, `localStorage` (`vault`, `width`,
  `graph.hidden`, `graph.hops`, `recent:<vault>`), `nextCommand`,
  `run("layout.resize")`, `run("pane.focus")`, `run("terminal.paste")`,
  `agents()`, `layout()`, `notify`, and `cx.write_to_clipboard`. The palette also uses
  `keys()`, `spaces()`, `panes()`, `knownAgents()`, `props()`, `closeOverlay`,
  `run("layout.show")`, `run("tab.new")` and `shared` / `setShared`. From `gpui-base`: `TextView.markdown(...).on_link_click`,
  `EditorState` + `Editor`, `InputState` + `Input`.
- `lib/tokens.js`: the one place where theme colors get their alpha.
  `alpha(color, a)` takes `#rrggbb` or `#rrggbbaa` and returns a full
  `#rrggbbaa` color. `tokens(theme())` returns these full colors:
  `dot` (`foreground` 11 %, 16 % on a light theme: the header dot texture),
  `accentTrack` (`accent` 12 %: the working bar track), `highlight` (`foreground`
  5 %, 8 % on a light theme: the inset top line),
  `glass` (`chrome` + 5 % `accent`) and `mainGlass` (`canvas` + 5 %
  `accent`; no mod uses it now), opaque with the glass off and at a per-theme opacity with it on
  (see Look), `line` (`foreground` 7 %), `pill` (`foreground` 6 %, also hover), `accentSoft` (`accent` 18 %),
  `glow` (`foreground` 5 %, the top sheen), `glowEnd` (`foreground` 0 %), `blockedSoft` (`blocked`
  15 %), `node` (`muted`), `nodeFar` (`muted` 80 %), `edge` (`foreground`
  22 %, decorative) and `edgeHot` (`foreground`). Constants: `PULSE` and `GLOW_ANGLE`
  (180).
  Pure helpers: `dotOffset(blockX)` (`blockX mod 6`, never negative), `contrast(a, b)`
  (WCAG ratio), `isLight(theme)` (luminance of `background` above 0.5), `mix(a, b, w)`
  (`#rrggbb` blend, w 0 gives a, 1 gives b) and `markLetter(mark, theme)`: the avatar letter
  color, the mark mixed toward white (dark theme) or black (light theme) with weight 0.25,
  raised in 0.05 steps up to 0.6 until it reaches 4.5:1 against the avatar (the mark at 20 % over
  `chrome`; with `window_blur` the real avatar also carries part of the desktop (100 % minus the theme's glass opacity, see Look), so the ratio holds
  only when the wallpaper is close to the theme).
  `statusColor(t, status, surface)` gives `{ color, ink }` for a status mark. `status` is working,
  blocked, done or idle (anything else reads `t.unknown`); `surface` is sidebar, tabs, raised, popover,
  pane or badge. The theme color is kept when it has 3:1 on every backdrop of the surface (the
  glass sheet over white and over black with the glass on, plus the pill, `accentSoft` and
  `blockedSoft` tints). Else it is mixed toward black (light theme) or white (dark theme) in 0.05
  steps, the first step that passes, at most 12 (0.6), never plain black or white. `ink` is black or
  white, whichever has more contrast on `color` (the "!" layer). It never throws: a missing color
  falls back to `muted`. `statusDot(theme, status)` has no mod user; kept, pinned by the locked tokens
  test. `PULSE` is the same: no mod user, kept, pinned by the locked tokens test.
  Tests: `tests/tokens.test.js`.
- `lib/ui.js`: `icon(p, size, color)`, a program's icon (a tinted SVG in
  `color`, else the picture as is; null without one), used by `guide-agents`,
  `herdsidian`, `herdsidian-pane`, `herdsidian-status` and `herdsidian-tabs`. `statusMark(t, status, size, surface, mod, { spin = true })`, the
  status shape (arc, triangle, check, pause, dash; the working arc turns everywhere, the tabs too), used by `herdsidian`
  (palette), `guide-agents`, `guide-spaces`, `herdsidian-tabs`, `herdsidian-pane`,
  `herdsidian-status` and `herdsidian-toast`. And `glow(k)`, the top sheen of the sidebar brand
  (`herdsidian-chrome`). It paints the full size of its block with
  `GLOW_ANGLE` from `k.glow` (top) to `k.glowEnd` (bottom edge, fully
  transparent). The brand is 40 px high. It uses the global gpui `window`, not herdr's `window` import.
  Also in `ui.js`: `headerDots(k, mod, blockX = 0)` (the dot texture, see Header dots),
  `needsPill(t, k, surface, mod, label)` (the
  "Needs you" pill; used by `guide-agents` (Agents header), `herdsidian` (palette) and
  `herdsidian-pane`), `workingBar(t, k, width, inset = 0)` (the working bar, inset from
  each side; null until the track has length; used by `herdsidian-pane`) and `keycap(t, text)` (the small key cap:
  h 18, radius 4, hairline `k.line`, 10.5 px `muted`; used by `herdsidian`, `herdsidian-chrome`,
  `guide-agents` and `guide-spaces`). `headerDots` is used by `herdsidian-chrome` and `herdsidian`,
  `glow` by `herdsidian-chrome`.
  It imports `gpui-kit`, so Node tests do not import it.
- `lib/layout.js`: `find(node, id)`, a tree search used by `herdsidian`,
  `herdsidian-tabs`, `herdsidian-toast`, `herdsidian-status` and `guide-agents`. And the
  sidebar rail helpers `narrow()` (width under 160 px) and `toggleSidebar()`
  (`narrow` is used by `guide-agents`, `guide-spaces`, `herdsidian-chrome` and `herdsidian-status`;
  `toggleSidebar` by `guide-agents` and `herdsidian-chrome`). It imports `herdr`, so
  Node tests do not import it.
- `lib/keys.js`: `formatChord(keys)` and `keyHint(bindings, action, layoutName)`, the
  key hints read from `keys()` (the `layout:<name>` section first, then `global`).
  Used by `herdsidian` (palette), `herdsidian-chrome` (the Search field), `guide-spaces` (the rail button), `guide-agents`
  and `herdsidian-tabs`, which shows the bound key
  beside each tab, New, Files and Changes, and in the Notes tooltip; no key, no hint.
  Also `SETTING_DEFAULTS` and `readSettings(raw)`, the defaults and validation of the
  settings store. Pure, so Node tests import it.
- `lib/settings.js`: the global `settings` store. `settings()` reads
  `shared("herdsidian.settings")` through `readSettings`; `setSetting(name, value)`
  writes it, and every mod re-renders. Three values: `keyHints` (`"modifier"`, labeled "On hover", the default; `"always"`; `"off"`;
  old booleans read as always / off), `usageInStatus` (default on) and `contextInSidebar`
  (default on; "Context in the sidebar", the context ring on each agent row). "On hover" shows
  the keys of `herdsidian-tabs` (tabs), `guide-agents` (`⌥⌘N`) and `guide-spaces` (the
  `⌃N` cap) on the row under the pointer, because a mod cannot see modifier keys while a
  terminal has the keyboard. "Off" hides them; header hints are tooltips. Tooltips
  elsewhere keep their key. Changed from ⌘K → Settings, whose Layout
  section also selects the right sidebar tab (`herdsidian-tabs.notes` / `.files` /
  `.changes` / `.git`), the sidebar width (`herdsidian.expand` / `herdsidian.rail`, handled by
  Notes' `nextCommand()`) and Usage in the sidebar footer. Imports `herdr`; in `herdsidian-tabs` it is imported as
  `herdsidianSettings`, because Herdr's own `settings()` is used there too.
- Copy rule: `lib/tokens.js`, `lib/ui.js`, `lib/layout.js`, `lib/keys.js`, `lib/settings.js` and `lib/glass.js` (in `herdsidian` and `herdsidian-tabs`) are the
  canonical files. Each mod that uses one carries a byte-identical
  `mods/<mod>/<name>.js`, because a mod folder is installed on its own. After
  you edit a canonical file, copy it into every mod that has it
  (`cp lib/tokens.js mods/<mod>/tokens.js`; `herdsidian-toast` carries `tokens.js` and `ui.js`; `ui.js` lives in
  `herdsidian`, `herdsidian-chrome`, `herdsidian-tabs`, `herdsidian-pane`, `herdsidian-status`, `herdsidian-toast`, `guide-agents` and `guide-spaces`). `npm run lint` fails if a copy
  differs.
- Icons: Herdr's `mods/workspace-chrome/*.svg` and `mods/files/*.svg`, plus
  the SVGs inside `herdsidian`, `herdsidian-tabs` and `herdsidian-pane`.
- Keys: `layout:herdsidian` (`cmd-shift-o` → `herdsidian-tabs.notes`,
  `cmd-k` → `mod.open:herdsidian`, `cmd-alt-1..9` → `guide-agents.focus-N`,
  `ctrl-1..9` → `space.select:N`, `cmd-alt-[`/`]` → `space.prev`/`next`,
  `cmd-[`/`]` → `agent.prev`/`next`, `cmd-l` → `herdsidian.link`,
  `cmd-shift-e`/`g`/`h` → `herdsidian-tabs.files`/`changes`/`git` (the toolbar's `nextCommand()`
  routes the sidebar to that tab), so every shortcut the sidebar and the toolbar show works) and `mod:herdsidian` (`cmd-s` →
  `herdsidian.save`, `cmd-e` → `herdsidian.mode`). Inside the palette, `⌘↵` and `⇥`
  are not in `keys.json`: the search field's `submit` event (with `secondary` set for
  `⌘↵`) and the key handler read them.
- Shared keys of the palette (`shared()` / `setShared()`). Each is written only when its
  value changes. The 5,000-note list never goes through `shared()`.

  | Key | Written by | Holds |
  |---|---|---|
  | `herdsidian.vault` | Notes (`init`, choose vault) | The vault path. |
  | `herdsidian.auto` | Notes (after an index build) | `{ vault, notes }`: notes with a non-empty `herdsidian:` list, at most 200. |
  | `herdsidian.memory` | Notes (`focus`) | The remembered agent per space, for `pickAgent`. |
  | `herdsidian.request` | Palette | `{ id, at, op, path?, vault }`: open a note or choose a vault. Notes handles an `id` once, and a request younger than 5 s at start. |
  | `herdsidian.context-rev` | Palette (after link) | A number. Notes reloads the context file when it changes. |
  | `guide-agents.order` | `guide-agents` | The first 9 agent addresses, in list order. |

- The overlay: `mods/herdsidian/mod.json` has the `overlay` block, and `keys.json` binds
  `cmd-k` to `mod.open:herdsidian` in `layout:herdsidian`. `herdsidian-chrome` runs
  `mod.open {name: "herdsidian"}` from its Search field (`guide-spaces` does the same from the rail button). `npm run lint` checks that every
  `mod.open:<name>` in `keys.json` names a mod in `mods/` or one shipped with Herdr
  (`picker` is on that list).

## Watch out

- `image()` takes a path relative to the app home and caches by path: a file that changes
  under the same name keeps showing the old picture, so the cache name changes with the file.
- `TextView.markdown` draws no images: the note is cut around them and each image is its own node.
- `fs/promises` has no `stat`, and its `unlink` removes the target of a link: no mod imports it
  (lint fails on it). Lint allows one `/bin/rm` line, in `image-io.js` only.
- Known gaps of note images: an outside write of a note that has images reads the whole vault's
  file list again (one `find`); the shell steps use BSD `stat -f` first and GNU `stat -c` second,
  so Linux needs GNU `stat`; a cache file planted with a valid name and the same size as the
  expected copy is served as a hit (the size is the only check of a hit); `openChecked` re-resolves
  at click time, but a swap between its `sh` step and `open` is not caught, and it does not refuse
  hidden folders (`classify` does at load); `sourceOf` maps only whole internal links.
- A layout command cannot exceed a block's `max`: that is why the right sidebar has `max` 10000.
- Never `layout.set`: change layout state only with `layout.show`, `layout.hide` and `layout.resize`.
- A second copy of the toolbar mod (the floating router) must check `routes()` so exactly one
  copy does each always-on job.
- `TextView` is exported by `gpui-base`, not `gpui-kit`.
- Theme files want `#rrggbb` (no alpha). Layout colors such as the pane
  border and the divider accept `#rrggbbaa`. The glass comes from the mods,
  which add alpha with `lib/tokens.js`.
- A theme name in the JSON cannot carry alpha. Use a name alone (`"accent"`,
  `"background"`) or a full hex. For a transparent theme color, add the alpha
  in the mod with `alpha()`. That is why the root is `#00000000` and not a
  theme gradient, which would hide the desktop.
- `window_blur` (Herdr App 0.1.16+) blurs the desktop behind the window on
  macOS, Windows and some Wayland compositors. Where the system cannot blur,
  the see-through parts show the desktop sharp. `herdr-app shot` saves only
  the app frame, so it does not show the desktop or the blur: check by eye.
- `shadow` on the pane frame shows nothing, so the cards have no shadow.
- `bg()` takes a plain color, not a gradient. The top sheen is painted with
  `window.paint_path(..., Background.linear_gradient(...))`, in
  `herdsidian-chrome` (sidebar header) and `herdsidian-tabs` (toolbar), both
  through `glow()` in `lib/ui.js`. It runs at 180° over the full block and ends
  fully transparent at the bottom edge (at 160° a faint band was left there).
  Use the gpui global `window`, never herdr's `window` import.
- `ui_font` is `.AppleSystemUIFont`. It loads with no error. Its visual
  effect on the UI text is still to be confirmed.
- `dim` is never used as text color (it fails contrast on the glass). Text
  uses `muted` or `foreground`. `dim` is only a dot or an icon color.
- `herdsidian-tabs`, `herdsidian-pane` and `herdsidian-status` are frozen
  copies of Herdr's `tabs`, `pane` and `workspace-status` at version 0.1.10
  (`cloned_from` in each `mod.json`). Fixes in newer Herdr versions do not
  reach them: when Herdr updates, diff each clone with the shipped mod.
- Disclosure: `herdsidian-status` runs programs, reads credentials and reaches the network
  (the Usage hover, `usage.js`; nothing runs with "Usage in the sidebar footer" off). On the first hover, and then at most every 5 minutes per
  agent, it runs `/bin/sh -c` with `/usr/bin/security`, `/usr/bin/plutil`, `/usr/bin/curl`, `cat`, `find`, `stat`, `sort`,
  `head`, `grep` and `tail`, and `opencode stats --days 7`. It reads Claude Code's login (Keychain
  item `Claude Code-credentials`, else `~/.claude/.credentials.json`) and Codex's session
  logs (`~/.codex/sessions`), and sends one `GET` to `https://api.anthropic.com/api/oauth/usage`.
  The token is read and sent inside one constant shell pipeline (`curl -H @-`, so it is in
  no argv); the mod never stores, logs, shows, refreshes or writes it. The cache is in
  memory only. Kiro and Grok add no new network host, no credential read, no `kiro` CLI and no write. Kiro: one
  read-only `/bin/sh` with `find`, `stat`, `grep` and `awk` does two things. It lists
  `<kiro>/sessions/cli/*.json` (the older format; `<kiro>` is
  `$KIRO_HOME` when it is an absolute path that is not `/`, not `$HOME` and not a parent of
  `$HOME`, else `~/.kiro`), and `readTextFile` reads each one (cwd, timestamps, credit counts;
  the title is never kept; a file of 1 MiB or more is never read and counts in `skipped`, so
  the card warns "N files skipped"). It also finds
  `<kiro>/sessions/<workspace hash or _global>/sess_<id>/messages.jsonl` files modified this month
  (newest first, at most 400), greps their `usage_summary` lines and prints only three fields: the
  line's timestamp, and each entry's unit and usage. Prompts, message bodies, tool names, and turn
  and execution ids are never printed. `messages.jsonl` is never read with `readTextFile`, so a
  file over 1 MiB still counts; files past the 400 cap or not readable count as skipped. Credits are
  the sum of `usage` where the unit is `credit`. A session in both formats (old `session_id` equals
  the `sess_` folder name, with or without the prefix) counts once; on the same timestamp the new
  line wins. Grok: the same listing and reads for the hook's state files,
  `${XDG_STATE_HOME:-~/.local/state}/herdsidian/grok/*.json`. `usage.js` is pure (parsers, formatting, scripts, cache) and has Node tests
  in `tests/usage.test.js` and `tests/usage-view.test.js`.
- Disclosure: `herdsidian-tabs` rewrites the person's layout file once on update. On start the
  toolbar copy (or the router copy while `work` is hidden) reads `${appHome()}/layouts/<name>.json`
  (the active layout, or a clone of it). Only a file with the 1.12 shape is changed, field by field
  and in place (the `status` block removed, the header and footer heights, the footer content, the
  `work-body` padding and `traffic_lights`); every other field stays, and a file with another shape
  is left alone. The write is a compare-and-swap (read, change, write only if the text is still the
  one read), so a second start or a second copy changes nothing more. It never runs `layout.set` and
  never touches `layouts/.state/`: the person's theme, widths and picks stay. It also keeps the
  gutter color in the same file when the theme changes, as before. The Herdr window buttons move at
  the next start. No new program, no network, no credential read.
- Disclosure: `guide-agents` reads agent files (the Context window on each agent row; nothing
  runs with "Context in the sidebar" off). Every 30 s while agents are listed it runs read-only
  `/bin/sh -c` with `find`, `stat`, `sort`, `head`, `tail` and `grep`. For Claude Code
  (`~/.claude/projects`) it walks up to 5 session logs of the agent's folder changed in the last
  day, newest first, looks only at the last 256 KiB of each, and stops at the newest interactive
  session (an `entrypoint` of `cli`, or none): SDK and other non-interactive runs are skipped. Its
  window is 1M when the top-level `requestedModel` ends in `[1m]` (or once use passes 200K), else
  200K. For Codex (`~/.codex/sessions`) it reads the first line and the last 256 KiB of each log
  changed in the last day, once per mtime and size. It keeps numbers, model ids and folders in
  memory. For Kiro it reads `<kiro>/sessions/cli/*.json`, and for Grok `herdsidian/grok/*.json` in
  the state folder, with `readTextFile`; of a Kiro file of 1 MiB or more it takes only the cwd
  (`head -c 4096`), and that folder shows no value. No new network host, no credential read, no
  `kiro-cli` or `grok` run. `agent-context.js` is pure; the parsers shared with Usage live in
  `lib/agent-files.js` (copied into `herdsidian-status` and `guide-agents`, lint checks the copies).
- Disclosure: `herdsidian` runs `git` for the Git tab, in the repo shown (the focused pane's, or the picked worktree). Reads run
  only while that tab is shown. Reads: status, branches, remotes, the top stash, the history (300
  commits per page) and one commit's files and patch. Writes: Fetch, Pull and Push reach the
  person's remotes with their own credentials (their SSH keys or credential helper); Herdsidian
  reads and stores no credential and adds no new network host. Pull is fast-forward only and
  Push never forces. Branch, Stash, Pop and a branch switch (`git switch --no-overwrite-ignore --no-recurse-submodules`, after
  `git branch --track` for a remote branch; never forced; the repo's `post-checkout` hook runs) change only the local repo. Every write but Fetch
  asks in the panel and re-checks the repo first. A remote repo on Windows has no network
  actions in v1. Network actions run with `GIT_TERMINAL_PROMPT=0` (no password prompt).
  Nothing is ever reset or force-pushed, and no stash is dropped except the one a successful
  Pop applies. A write keeps running after you leave the tab; when it ends while another tab
  or another repo is shown, a Herdr notice titled "<folder>: <Action> done" or "<folder>:
  <Action> failed" is sent, and its body is the first line of git's result (on the same repo
  with Git shown, the result panel shows instead). Output otherwise stays in
  memory only: never in `shared()`, `localStorage`, a file or a log. The Changes tab reads no agent session file.
  The Changes tab now writes to the git index and the work tree of that repo: Stage, Unstage and
  Discard (Discard only after a confirm in the tab and a re-check of the file). It runs `git add`,
  `git restore` and `git rm --cached` on the row you pick (a rename is two paths; Stage on an
  untracked folder adds its files; never `--force`, `reset`, `clean` or `stash`). Before a Discard
  it also reads `rev-parse`, `status --porcelain=v2`, `hash-object` and `ls-files`, runs a small
  `sh` check that the file exists, and reads git's operation files such as `MERGE_HEAD` (also read with the list while the tab is shown). It
  moves a file that git does not track, or that is not in the last commit, to the macOS Trash
  with `/usr/bin/trash` (only in `vault-io.js`). A remote machine has no Trash, so that Discard is
  off there. One git write of the mod runs at a time, in the Changes and Git tabs. A commit's text can be private: use demo data for any published picture.
- Grok hook: `scripts/grok-status-line.sh` (macOS; only `/bin/sh` and `/usr/bin/plutil`) is
  installed by hand in `~/.grok/config.toml` as `[ui.status_line]` with `type = "command"`;
  Herdsidian never edits that file. It writes only
  `${XDG_STATE_HOME:-~/.local/state}/herdsidian/grok/<session id>.json` (folder 0700, file 0600,
  11 keys, temp file then `mv`), never deletes, and has no network or `git` use. Contract: `v`,
  `session_id`, `cwd`, `model`, `updated_at` (ms), `cost_usd`, `context_window_size`,
  `context_tokens`, `used_percentage`, `session_input_tokens`, `session_output_tokens`; `null`
  for what Grok did not send.
- Never hard-code a color in a mod. `npm run lint` rejects any hex literal
  (3, 4, 6 or 8 digits) in `mods/**/*.js`, and alpha glued to a string
  (`+ "26"`, `` `${c}2e` ``). The only exception is the six space avatar
  colors (`MARK`; the letter is derived by `markLetter`), and only in
  `mods/guide-spaces/main.js`. The `tokens.js`, `ui.js` and `layout.js`
  copies must equal `lib/`, and mods named by the layout and keys must exist
  in `mods/` or ship with Herdr (`workspace-chrome`, `files`, `changes`).
- The sidebar toggle writes `sidebar.collapsed` as well as the width: Herdr's
  own `agents` and `workspace-chrome` mods still read that flag. Both
  `herdsidian-chrome` and `guide-agents` restore to 248 px.
- `watchFolder` reports `.obsidian/workspace.json` writes all the time:
  filter them, or the open note reloads and the editor loses its cursor. Notes
  reads that file for the sort order, and loads the tree only when it changed.
- Never reopen the note after your own save; compare with the saved text.
- Callbacks run later (after Save/Discard) must take their own `cx`.
- `writeTextFile` rejects for any failure; re-read the file to tell a stale
  snapshot (conflict) from another error.
- `<mod>.<command>` keys reach shown copies only: `⌘S`/`⌘E` do nothing while
  Notes is hidden.
- `⌘L` (`herdsidian.link`) is a `<mod>.<command>` key too: it works only
  while Notes is shown.
- Herdr cannot type into a terminal without pressing Enter, so Send pastes
  (`pane.focus` then `terminal.paste`). Notes never calls `terminal.send` or
  `keys`; `npm run lint` rejects them in `mods/herdsidian`.
- Claude Code collapses a paste of about 1,200 characters into
  `[Pasted text]`. Send stops at 600 to stay well under it.
- The paths stay on the clipboard after Send, by design.
- Wikilinks split across two lines are not indexed (`awk` reads line by
  line).
- Use `globalThis.window.paint_path` for the graph. Herdr's `window` import
  shadows the gpui global; `npm run lint` rejects a bare `window.paint_path`.
- No per-frame animation. The layout is computed once, in `cx.spawn` (off
  the render path), and render only reads the result. Never start work from
  `render`.
- The context file is not live-reloaded: a link made in another Herdr window
  shows only after this one reloads it.
- Graph marks reach at least 3:1 and muted labels at least 4.5:1 in all
  eight themes (the `edge` line is decorative).
- `⌘L` with no note open opens the picker without moving the keyboard focus;
  a click focuses it. Send pastes only after the focus has reached the
  agent's terminal (it waits 50 ms after `pane.focus`), otherwise it only
  copies. A context file from a newer Herdsidian is shown in the strip and
  never overwritten.
- The palette is a second copy of the `herdsidian` mod, so:
  - `localStorage` is not shared between the Notes copy and the popup copy. The popup
    reads the vault from `shared("herdsidian.vault")`, so Notes must have started once
    (shown with `⇧⌘O`) before the palette knows the vault, the auto links and the
    agent memory.
  - Module-level state is per copy. Do not keep palette state in a module variable.
  - `herdsidian.<command>` keys (`link`, `save`, `mode`) reach shown copies only. The
    popup copy gets them while it is open; a hidden Notes does not.
  - Esc is handled by Herdr, not by the mod. No key event arrives. The `close()` hook
    runs on every close, so cleanup goes there.
  - A synthetic osascript click is not delivered to GPUI. Test a click outside the
    palette with a real click.
  - `fs/promises` is not available. Read a file's time with `stat -f %m` through `exec`
    (`noteTime`, about 12 ms).
  - One `find` over 5,000 notes takes about 30 ms. The palette runs it once per open, in
    `cx.spawn`, never in `render`, and never builds the link index.
  - A Send from the palette must finish its paste before the copy ends: it pastes, then
    closes. A closed overlay ends its async work.
  - The palette files are under the no-submit lint rule like the rest of
    `mods/herdsidian`. `⌘↵` is read as `submit` with `secondary`, never as the string
    `"enter"`.
  - `palette.js`, `send.js`, `notes.js`, `context.js`, `graph.js`, `actions.js` and `refs.js`
    must not import `herdr`, `gpui-kit` or `gpui-base`. `npm run lint` reports the file and line.
  - Right-click menu on the tree. The menu rows are New note and New folder on a folder,
    Rename and Delete on a note or a folder; the vault root offers only the two New rows.
    The menu, the prompt and the confirmation are overlay copies that never touch the disk:
    each posts one request in `shared("herdsidian.vault-action")` (`{ id, at, vault, op,
    path, kind, name? }`), and Notes checks it again and does the work. An id runs once; a
    stale request is ignored.
  - Delete goes to the Trash with `/usr/bin/trash -s <absolute path>`. The item must be gone
    afterwards, or the delete counts as failed. Nothing removes a file for good, and a
    rename never overwrites an existing item.
  - A rename moves the item first, then updates the links to it in the other notes
    (wikilinks, Markdown links and embeds, and attachment links), and shows one message.
    Limits: frontmatter, code (fenced blocks and inline spans) and reference-style
    definitions stay as written. So do links the app opens that have no form to keep: a
    Markdown link with no `.md` (`[t](Old)`, `[t](./Old)`, `[t](F/n)`), an absolute path
    (`[t](/Old.md)`, `[[/Old]]`) and a URL-shaped wikilink (`[[https://a.com/Old]]`). When one
    selects the renamed item, its note is listed under "Not updated". A note that cannot be
    updated (read-only, changed on disk, or over 1 MiB once written) stays as it was and is
    listed there too. The
    message also reports links left as written, notes past the check cap and attachment
    links that were not checked. Nothing is rolled back.
- Herdr runs a single window (`window()` has no id and there is no new-window command), and `shared()` is app-wide, so palette requests are not scoped to a window. Revisit this if Herdr adds multi-window support.
- The shipped `picker` is not removed. It stays reachable through the person's own
  `cmd-p` binding; only `layout:herdsidian`'s `cmd-k` changed.
- Clicks in Settings → Look are saved in `layouts/.state/` and win over the
  layout file. If `terminal_opacity` or the pane look is not what the file
  says, check `herdr-app status` and re-save the layout file.

## Release steps

1. Add the version at the top of `RELEASES` in `lib/release.js` (newest first), and copy the
   file to its mod copies as lint requires.
2. Add its `## x.y.z` entry at the top of `CHANGELOG.md`, in the same order as `RELEASES`.
3. Copy it: `cp CHANGELOG.md mods/herdsidian/CHANGELOG.md`.
4. `npm run lint` and `npm test` pass, then tag `v<version>`.

## Done when

- The eight `themes/hs_*.json` are in `~/.config/herdr-app/themes/`
  and show in Settings → Look.
- `herdr-app check` passes for all eight mods: `herdsidian`,
  `herdsidian-chrome`, `guide-spaces`, `guide-agents`, `herdsidian-tabs`,
  `herdsidian-pane`, `herdsidian-status` and `herdsidian-toast`.
- `layout.switch herdsidian` shows the glass look, hints on spaces and
  agents, and no errors in `herdr-app status`.
- Each theme gives the glass its own tint (`app.theme` with each name).
- `⇧⌘O` shows Notes; a first run offers Choose a vault. `⌘K` opens the Herdsidian palette.
- `⌘K` opens a popup 40 px from the top, 680 px wide, and the search field has the
  keyboard at once. `⌘K` again, `Esc` or a click outside closes it, and typing then
  lands in the terminal that had the keyboard.
- The palette shows All / Notes / Agents / Commands / Settings. `↵` opens a note, focuses an agent,
  runs a command or changes a setting (the palette stays open). `⇥` previews a note. With no vault it says "Open Notes once
  (⇧⌘O) to choose a vault".
- `⌘↵` on a note pastes its path into the agent that was focused at open, never
  presses Enter, and leaves the agent `idle`. With no agent it does nothing and the
  footer says why.
- A `⌥⌘N` hint on an agent row matches the key in the agents list.
- A note opened from the palette while a note has unsaved changes asks Save / Discard /
  Cancel first.
- A note opens in Read, a `[[wikilink]]` opens its target, `⌘E` edits,
  `⌘S` saves to disk.
- Editing the file from a shell while it has unsaved edits, then `⌘S`,
  shows the conflict banner and leaves the file untouched.
- Collapse makes a 44 px rail; expand brings back the previous width.
- The Graph shows the open note's links at 1 and 2 hops (40 nodes at most),
  pans, zooms and opens a note on click; hide and hops survive a restart.
- `⌘L` links the open note; `context.json` appears under
  `${XDG_STATE_HOME:-~/.local/state}/herdsidian/`, not in the vault.
- Send pastes `@path` into Claude Code (plain path for others), never
  presses Enter, and leaves the paths on the clipboard.
- `npm test` passes (307 tests: `graph.test.js`, `context.test.js`, `palette.test.js`,
  `send.test.js` and the rest; the 5,000-note index builds in about 70 ms) and
  `npm run lint` exits 0.
- `herdr-app status` shows no errors after the install, and one overlay while the
  palette is open, none after it closes.
