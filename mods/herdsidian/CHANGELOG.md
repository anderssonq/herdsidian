# Changelog

## 1.14.0

### New
- **Images in Changes.** In a local repo, click an image (png, jpg, jpeg, gif, webp, svg) to see the picture, not "Binary file, no preview" or, for an SVG, its text. A new image shows alone. A changed image shows before and after, side by side in a wide diff and stacked in a narrow one. A deleted image shows the version before. The limits are the same as Notes: 10 MB, 50 million pixels, SVG only when safe and 1 MB or less. A repo on a remote machine keeps the notice.
- **Every file of a new folder.** Changes lists each file inside a new folder, at every level, as an IDE does, up to 500 rows. Over 5,000 new files, new folders show as one row with a notice.

### Changed
- The Changes badge, the worktree bar and the Git tab count new files one by one, not each new folder as one.
- The image cache also keeps the last-commit version of an image whose diff you open in Changes.

## 1.13.0

### New
- **More room for the pane.** The status bar is gone and the headers are thinner (40 px), so in an 800 px window the pane gets 46 px more height.
- **Flat tabs.** The tabs sit on the gutter sheet with no track behind them. The active tab is raised.
- **Search in the sidebar header.** The brand row now holds the traffic lights, a "Search" field with its key, and the sidebar toggle. The logo and the name are gone. On the rail Search is a 28 px button at the top of the Spaces rail.
- **One-line footer.** It shows the machine, the Usage pill and two buttons: Add machine and Settings. The pill shows one provider; the others are in the hover card. On the rail the footer is the Settings button alone.
- **Branch on the selected space.** The branch shows as a chip on the row of the selected space.
- **Agents count and Needs you.** The Agents header shows "Agents · N". The "Needs you" pill sits there too, and a click focuses the next blocked agent.
- **Status marks in shapes.** Working is an arc that turns, blocked is a triangle, done is a check, idle is a pause and unknown is a dash. They replace the round dots.

### Changed
- In Priority, the status sections have no title. A 2 px rail in the status color groups their rows. Click the rail to fold the section to one line, "<status> · <count> ▸"; click the line to open it. The fold is remembered like the Pinned and space groups.
- The setting is now called **Usage in the sidebar footer**. Your choice is kept.
- The right sidebar header is 40 px.
- The first time it starts, the toolbar mod migrates your `layouts/herdsidian.json` in place, field by field. It keeps your clicks (theme, glass, gutter color, sidebar widths) and your edits to other fields.
- The window buttons on macOS move at the next start of Herdr.

## 1.12.0

### New
- **Drag the file list in Changes.** In full width, drag the line between the file list and the diff to read long file names. A double click goes back to the first width. The width is remembered.
- **Notes in Obsidian's order.** The tree uses the sort order chosen in Obsidian (name, modified or created time) and follows it when you change it. Names sort as in Obsidian: `note 2` before `note 10`, with no difference for capitals. The Files tab sorts names the same way.

### Changed
- Notes reads only the folders that changed, and one time for changes that come together.
- Changes reads git again when you come back to Herdr, and every 30 seconds while you look at it.

### Fixed
- The note you read keeps its scroll position when an agent changes it, and when the change marks go away.

## 1.11.0

### New
- **Select code in a diff.** Drag over the code of a diff in Changes or Git to select any part of it, then press `⌘C` to copy it without the signs. A double click selects a word and a triple click a line. Shift and a click extend the selection, and `Esc` clears it.
- **Send the selection to an agent.** Right-click the selected code to copy it, send it to the focused agent or copy `path:12-18`.

## 1.10.0

### New
- **Switch branches in the Git tab.** Click the branch name to find a local or remote branch, then confirm. Your uncommitted changes come along, and git stops if the switch would overwrite one. The confirm names an agent that is working in that folder.
- A branch that is open in another worktree takes you to that worktree.

### Changed
- The Git button you need next (Fetch, Pull or Push) is highlighted and shows its count. The dots on the buttons are gone; the tooltip says which ones ask first.
- A commit's details take less room, so more of its files fit.
- In the left sidebar, Agents gets twice the height of Spaces.

## 1.9.0

### New
- **Choose the worktree.** When a repo has several git worktrees, a bar under the tabs lets Files, Changes and Git show any of them. Your terminal stays where it is, and one click goes back to following the focused pane.
- **See work in other worktrees.** A dot marks a worktree that changed since you last looked at it, also when the agent runs in a pane of another folder. The Changes tab shows the dot too.

### Fixed
- In a linked worktree, Changes and Git now notice a commit or a `git add` made in a terminal, and a merge or rebase in progress.

## 1.8.1

### Fixed
- The result of a Git action is no longer lost when you move to another repo just before it ends.
- Stage and Unstage do not run while the last read of the repo failed, so a file that got a conflict meanwhile is not marked as resolved.

## 1.8.0

### New
- **Changes side by side in full width.** In full width the Changes tab keeps the file list on the left and shows the diff on the right.

## 1.7.0

### New
- **Stage, unstage and discard from the Changes tab.** Hover a file, right-click it or open its diff to stage it, unstage it or discard its changes. Discard asks first, and a file git does not track goes to the Trash.
- **Staged marks.** A file in the Changes list shows when it is staged or partly staged.

## 1.6.0

### New
- **Images in Notes.** Read mode shows `![[image.png]]`, `![[image.png|300]]` and `![alt](path.png)` from your vault (PNG, JPEG, GIF and WebP animated, SVG). Click opens it in the system viewer; right-click copies its path or reveals it in Finder.
- **Safe by design.** Images are read only from inside the vault and copied to a small cache (up to 10 MB each); remote images show as a link and are never downloaded.

## 1.5.0

### New
- **Full-width sidebar.** Press ⇧⌘M, the new header button or Settings → Layout → Full width to give the right sidebar the whole window; press again to go back to the width you had.
- **Snap when you drag it wide.** Drag the sidebar so wide that the terminals would get too narrow and it snaps to full width when you let go; drag the left edge back to bring the columns back.

## 1.4.0

### New
- **Hide the tabs you do not use.** Open the palette (⌘K), go to Settings → Sidebar tabs, and turn a tab off, or right-click a tab and choose Hide tab. One tab always stays.
- **A welcome for new users.** A short tour of the right sidebar and the main keys, shown once on first start. Open it again from Settings → Help.
- **What's new.** Help shows the notes of the installed version. After an update, the notes of the versions in between open once.

## 1.3.0

### New
- **Glass opacity per theme.** Each theme now sets how see-through the window glass is, and the glass keeps a gutter around the panes.

## 1.2.0

### New
- **A Git tab.** See history and branches, and see a diff for each file. Git actions ask you to confirm first.
- **Animated tabs.** Switching tabs animates, and you can reorder the tabs and split the right sidebar.
- **A right-click menu on text.** Right-click text in a note, a file or a diff to use it.

### Fixed
- Long diff lines now wrap inside the pane instead of panning sideways.

## 1.1.0

### New
- **Quieter alerts.** The needs-you card is skipped for the pane you are looking at.

## 1.0.0

### New
- **Your Obsidian vault in Herdr.** Notes sits in a right sidebar and opens your vault.
- **A command palette.** Press ⌘K to search and run commands, and send a note to an agent.
- **A note graph and agent context.** The Notes panel shows the local graph of a note and the context of an agent.
- **Eight themes.** Themes follow Herdr, with light variants.
- **Window glass.** A glass window with desktop blur, with a switch in Settings.
- **Archive and Restore.** Hide spaces and agents in an Archived section, and archive or restore them from the ⌘K palette.
- **Agent toast cards.** Cards tell you when an agent needs you. Close a card with the X, or go to the agent from an error.
- **Usage.** See usage for Kiro and Grok, and a context ring for each agent.
- **A new sidebar.** Settings in the palette, and a key to jump to the next blocked agent.
- **Files and Changes together.** Open them side by side, next to Search.
- **Notes.** A right-click menu in the vault tree, and a mark on notes changed outside Herdsidian.

### Fixed
- Links inside code are ignored, and the vault watcher is more robust.
- The key hints always show on the space rows.
- Kiro credits are read from messages.jsonl.
