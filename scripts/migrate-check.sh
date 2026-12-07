#!/usr/bin/env bash
# Live check of the 1.12 -> 1.13 layout migration (spec U1 to U5, N2), in a demo window of its own.
#
#   scripts/migrate-check.sh [--glass-on] [--clone] [--keep]
#
# It starts scripts/demo.sh with the 1.12 layout (tests/fixtures/layout-1.12.0.json) and the 1.12 mods
# (git archive of 55fdc70 into a temp folder; your working tree is never checked out over), sets glass
# Off (or leaves it On with --glass-on), a sidebar width, Notes shown with a width, a light theme and a
# tab, backs up layouts/.state and the layout file, copies the working-tree mods only, waits for the
# reload and compares: .state `nodes` (all but the removed `status`) and `theme` equal; the layout file
# equals migrateLayout(backup) (only the planned paths differ; glass fields kept); `herdr-app status`
# has no errors. Then it quits the window, rewrites window.json to the start size, starts it again and
# compares once more. Each check prints PASS or FAIL; the exit code is 1 when any failed.
#
#   --glass-on  run with the glass On (the gutter color is ignored in the file diff: the mod keeps it)
#   --clone     the active layout is a clone of herdsidian (layout.clone), so the clone file is migrated
#   --keep      keep the demo folder at the end (it is kept anyway when a check fails)
#
# DEMO_DIR picks the demo folder (default: $TMPDIR/hsdm; its last part must start with "hsd").
# DEMO_SIZE sets the window size (default 1440x900). It never calls layout.set and never writes
# layouts/.state: it only reads that folder. Do not run it from a shell that points at the demo.
set -euo pipefail

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
old_rev=55fdc70
glass=off
clone=no
keep=no
for a in "$@"; do
  case $a in
    --glass-on) glass=on ;;
    --clone) clone=yes ;;
    --keep) keep=yes ;;
    *) echo "usage: scripts/migrate-check.sh [--glass-on] [--clone] [--keep]" >&2; exit 2 ;;
  esac
done

dir=${DEMO_DIR:-${TMPDIR:-/tmp}/hsdm}
dir=${dir%/}
case $dir in
  *[[:space:]]*|"") echo "DEMO_DIR must be a folder without spaces (got: '$dir')." >&2; exit 2 ;;
esac
if [[ $dir == / || $(basename "$dir") != hsd* ]]; then
  echo "DEMO_DIR's last part must start with hsd (got: '$dir')." >&2
  exit 2
fi
mkdir -p "$(dirname "$dir")"
dir=$(cd "$(dirname "$dir")" && pwd -P)/$(basename "$dir")
src=$dir-src # the 1.12 repo tree the demo installs from; outside $dir, which demo.sh wipes
size=${DEMO_SIZE:-1440x900}
fixture=$repo/tests/fixtures/layout-1.12.0.json
[[ -f $fixture ]] || { echo "Missing $fixture." >&2; exit 2; }
git -C "$repo" cat-file -e "$old_rev^{commit}" 2>/dev/null || { echo "Commit $old_rev is not in this repo." >&2; exit 2; }
if [[ ${HERDR_APP_HOME:-} == "$dir/app" ]]; then
  echo "This shell already points at the demo (HERDR_APP_HOME)." >&2
  exit 2
fi

lname=herdsidian
[[ $clone == yes ]] && lname=hsd-clone
app=$dir/app
layout_path=$app/layouts/$lname.json
state_path=$app/layouts/.state/$lname.json
mig=$dir/mig
fails=0

in_demo() {
  env -u HC_TERMINAL_SOCKET -u HC_TERMINAL_ID -u HC_RUNTIME -u HC_SCOPE \
    HOME="$dir/home" PATH="$dir/bin:$PATH" HERDR_APP_HOME="$dir/app" XDG_CONFIG_HOME="$dir/cfg" \
    XDG_STATE_HOME="$dir/st" XDG_RUNTIME_DIR="$dir/rt" HC_SESSION=hsd \
    HERDR_RELEASES_URL=http://127.0.0.1:9 HERDR_TELEMETRY=0 DO_NOT_TRACK=1 "$@"
}
answers() { in_demo herdr-app status 2>/dev/null | grep -q '"layout"'; }
hdo() { in_demo herdr-app do "$@" >/dev/null; }
demo() { DEMO_DIR=$dir DEMO_SIZE=$size DEMO_LAYOUT=$fixture zsh "$src/scripts/demo.sh" "$@"; }
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1${2:+: $2}"; fails=$((fails + 1)); }
# usage: wait_until <tries> <cmd...>  (every 0.5 s)
wait_until() {
  local n=$1 i
  shift
  for ((i = 0; i < n; i++)); do "$@" && return 0; sleep 0.5; done
  return 1
}

cleanup() {
  local code=$?
  demo stop >/dev/null 2>&1 || true
  if [[ $fails -eq 0 && $code -eq 0 && $keep == no ]]; then
    demo stop --clean >/dev/null 2>&1 || true
    [[ -f $src/.hsd-src ]] && rm -rf "$src"
  else
    echo "Kept $dir (and $src) for a look. Remove with: scripts/demo.sh stop --clean (DEMO_DIR=$dir)." >&2
  fi
}
trap cleanup EXIT

# The 1.12 tree: its mods, themes, keys and layout assets, plus today's demo.sh (which has DEMO_LAYOUT).
# demo.sh installs from the folder above its own scripts/, so this copy is the "repo" it sees.
if [[ -e $src ]]; then
  if [[ ! -f $src/.hsd-src ]]; then
    echo "$src exists and is not a folder this script made (no .hsd-src); not touching it." >&2
    exit 2
  fi
  rm -rf "$src"
fi
mkdir -p "$src/scripts" "$src/lib"
: > "$src/.hsd-src"
git -C "$repo" archive "$old_rev" mods themes layouts keys.json lib/release.js | tar -x -C "$src"
cp "$repo/scripts/demo.sh" "$src/scripts/demo.sh"

# The node helper: one file, one mode per call.
helper=$src/check.mjs
cat > "$helper" <<'JS'
import { readFileSync, writeFileSync, renameSync } from "node:fs";
const repo = process.env.REPO;
const [mode, ...a] = process.argv.slice(2);
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const isObj = (v) => v !== null && typeof v === "object";
const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;
const same = (x, y) => JSON.stringify(sortKeys(x)) === JSON.stringify(sortKeys(y));
function diffs(x, y, path = "", out = []) {
  if (same(x, y)) return out;
  if (isObj(x) && isObj(y) && Array.isArray(x) === Array.isArray(y)) {
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) diffs(x?.[k], y?.[k], `${path}/${k}`, out);
  } else out.push(`${path}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`);
  return out;
}
const show = (list) => { for (const d of list.slice(0, 12)) console.log("  " + d); if (list.length > 12) console.log(`  ... ${list.length - 12} more`); };
const glass = await import(`${repo}/lib/glass.js`);
const mig = await import(`${repo}/lib/layout-migrate.js`);
let bad = 0;

if (mode === "state-has") { // the clicks reached .state
  const s = read(a[0]);
  process.exit(s.nodes?.sidebar?.size?.px === 300 && s.nodes?.sidebar?.hidden === true && s.nodes?.herdsidian?.size?.px === 410 ? 0 : 1);
} else if (mode === "status-pick") { // <status json file> <key>: the first value of that key, as JSON ("" when none)
  const find = (v) => {
    if (!isObj(v)) return undefined;
    if (Object.hasOwn(v, a[1])) return v[a[1]];
    for (const c of Object.values(v)) { const r = find(c); if (r !== undefined) return r; }
    return undefined;
  };
  const r = find(read(a[0]));
  console.log(r === undefined ? "" : JSON.stringify(r));
} else if (mode === "theme-picked") {
  process.exit(JSON.stringify(read(a[0]).theme ?? null).includes("hs_nord_light") ? 0 : 1);
} else if (mode === "glass-is") { // <layout file> on|off
  process.exit(glass.isGlass(read(a[0])) === (a[1] === "on") ? 0 : 1);
} else if (mode === "glass-set") { // <layout file> on|off: the look fields only, as the Settings switch writes
  const next = glass.withGlass(read(a[0]), a[1] === "on");
  writeFileSync(`${a[0]}.tmp`, JSON.stringify(next, null, 2) + "\n");
  renameSync(`${a[0]}.tmp`, a[0]);
} else if (mode === "old-shape") { // exit 0 while the layout file still has the 1.12 shape
  process.exit(mig.isOldShape(read(a[0])) ? 0 : 1);
} else if (mode === "state-same") { // <backup .state> <current .state>
  const [before, now] = [read(a[0]), read(a[1])];
  const ids = Object.keys(before.nodes ?? {}).filter((id) => id !== "status");
  const nodeDiffs = ids.flatMap((id) => diffs(before.nodes[id], now.nodes?.[id], `/nodes/${id}`));
  if (nodeDiffs.length) { console.log("nodes changed:"); show(nodeDiffs); bad = 1; }
  const themeDiffs = diffs(before.theme, now.theme, "/theme");
  if (themeDiffs.length) { console.log("theme changed:"); show(themeDiffs); bad = 1; }
  process.exit(bad);
} else if (mode === "layout-same") { // <backup layout> <current layout> on|off
  const text = readFileSync(a[0], "utf8");
  const res = mig.migrateLayout(text);
  if (!res.changed) { console.log("  the backup has no 1.12 shape (nothing to migrate)"); process.exit(1); }
  let expected = JSON.parse(res.text);
  let now = read(a[1]);
  const before = JSON.parse(text);
  if (a[2] === "on") { // the mod keeps the gutter color in step with the theme: not a migration path
    expected = glass.withGutter(expected, "#gutter");
    now = glass.withGutter(now, "#gutter");
  }
  const d = diffs(expected, now);
  if (d.length) { console.log("the file is not migrateLayout(backup); differing paths:"); show(d); bad = 1; }
  const fields = ["window_blur", "background", "terminal_opacity", "colors"];
  const g = fields.flatMap((k) => diffs(before[k], now[k], `/${k}`));
  if (g.length) { console.log("glass fields changed:"); show(g); bad = 1; }
  if (glass.isGlass(now) !== (a[2] === "on")) { console.log("  glass is not " + a[2]); bad = 1; }
  const again = mig.migrateLayout(readFileSync(a[1], "utf8"));
  if (again.changed) { console.log("  the file still migrates (not idempotent)"); bad = 1; }
  process.exit(bad);
} else if (mode === "status-errors") { // <status json file>
  const found = [];
  const walk = (v, path) => {
    if (!isObj(v)) return;
    for (const [k, val] of Object.entries(v)) {
      const p = `${path}/${k}`;
      if ((k === "errors" || k === "error") && (Array.isArray(val) ? val.length : isObj(val) ? Object.keys(val).length : val)) found.push(`${p}: ${JSON.stringify(val)}`);
      else walk(val, p);
    }
  };
  walk(JSON.parse(readFileSync(a[0], "utf8")), "");
  show(found);
  process.exit(found.length ? 1 : 0);
} else {
  console.log("unknown mode " + mode);
  process.exit(2);
}
JS
node_check() { REPO=$repo node "$helper" "$@"; }

migrated() { ! node_check old-shape "$layout_path"; }
gone() { ! answers; }
clicks_in() { node_check state-has "$state_path" 2>/dev/null; }
theme_in() { node_check theme-picked "$state_path" 2>/dev/null; }

# One round of checks against the backups: .state, the layout file, the status errors.
compare() {
  local label=$1 out
  if out=$(node_check state-same "$mig/state.bak.json" "$state_path" 2>&1); then
    pass "$label: .state nodes (all but status) and theme equal"
  else
    fail "$label: .state nodes and theme"; echo "$out"
  fi
  if out=$(node_check layout-same "$mig/layout.bak.json" "$layout_path" "$glass" 2>&1); then
    pass "$label: layout file is migrateLayout(backup), glass fields kept, idempotent"
  else
    fail "$label: layout file"; echo "$out"
  fi
  in_demo herdr-app status > "$mig/status-$label.json" 2>/dev/null || true
  if out=$(node_check status-errors "$mig/status-$label.json" 2>&1); then
    pass "$label: herdr-app status errors empty"
  else
    fail "$label: herdr-app status errors"; echo "$out"
  fi
  local tab_now; tab_now=$(node_check status-pick "$mig/status-$label.json" tab 2>/dev/null || true)
  if [[ -n $tab_before && $tab_now == "$tab_before" ]]; then
    pass "$label: picked tab unchanged ($tab_now)"
  else
    fail "$label: picked tab" "before '$tab_before', now '$tab_now'"
  fi
}

echo "== Starting the demo with the 1.12 layout and mods ($old_rev), glass $glass, clone: $clone"
demo
mkdir -p "$mig"

if [[ $clone == yes ]]; then
  hdo layout.clone '{"name":"herdsidian","as":"hsd-clone"}'
  wait_until 20 test -f "$layout_path" || { fail "the clone layout file exists" "$layout_path"; exit 1; }
  # The clone must be the active layout; layout.clone should show it, else switch to it.
  in_demo herdr-app status > "$mig/status-clone.json" 2>/dev/null || true
  if ! node_check status-pick "$mig/status-clone.json" layout | grep -q 'hsd-clone'; then
    hdo layout.switch '{"name":"hsd-clone"}' || true
    sleep 2
    in_demo herdr-app status > "$mig/status-clone.json" 2>/dev/null || true
    node_check status-pick "$mig/status-clone.json" layout | grep -q 'hsd-clone' \
      || { fail "the clone is the active layout (herdr-app status layout)" "$(node_check status-pick "$mig/status-clone.json" layout)"; exit 1; }
  fi
  pass "the clone is the active layout"
fi
[[ -f $layout_path ]] || { fail "the layout file exists" "$layout_path"; exit 1; }
node_check old-shape "$layout_path" || { fail "the start layout has the 1.12 shape"; exit 1; }
# Glass lives in the layout file. Write it as the Settings switch does (never layout.set: it deletes .state).
if ! node_check glass-is "$layout_path" "$glass"; then
  node_check glass-set "$layout_path" "$glass"
  sleep 3
fi

echo "== Setting the person's clicks"
hdo layout.resize '{"id":"sidebar","px":300}'
hdo layout.show '{"id":"herdsidian"}'
hdo layout.resize '{"id":"herdsidian","px":410}'
hdo app.theme '{"name":"hs_nord_light"}'
hdo tab.select '{"index":2}'
hdo layout.hide '{"id":"sidebar"}' # the left sidebar hidden, with its 300 px kept
if wait_until 40 clicks_in; then pass "clicks reached .state (sidebar 300 px and hidden, Notes 410 px)"; else fail "clicks reached .state" "$state_path"; exit 1; fi
if wait_until 20 theme_in; then pass "light theme pick reached .state"; else fail "light theme pick reached .state (hs_nord_light)"; fi
sleep 3 # let the 1.12 mods settle (the gutter sync with the glass on) before the backup

echo "== Backing up .state and the layout file (read only)"
cp "$state_path" "$mig/state.bak.json"
cp "$layout_path" "$mig/layout.bak.json"
in_demo herdr-app status > "$mig/status-before.json" 2>/dev/null || true
tab_before=$(node_check status-pick "$mig/status-before.json" tab 2>/dev/null || true)
if [[ -n $tab_before ]]; then pass "picked tab recorded from status: $tab_before"; else fail "the picked tab is readable in herdr-app status (key tab)"; fi

echo "== Copying the working-tree mods (the layout is not touched)"
for m in "$repo"/mods/*/; do
  n=$(basename "$m")
  [[ $n == herdsidian-tabs ]] && continue
  rm -rf "$app/mods/$n" && cp -R "$m" "$app/mods/$n"
done
rm -rf "$app/mods/herdsidian-tabs" && cp -R "$repo/mods/herdsidian-tabs" "$app/mods/herdsidian-tabs" # last: it does the migration
if wait_until 80 migrated; then pass "the layout file was migrated after the reload"; else fail "the layout file was migrated within 40 s"; fi
sleep 5
compare live

echo "== Quitting, restoring the window size, starting again"
hdo app.quit || true
wait_until 40 gone || fail "the window quit"
# Herdr reopens the window at the screen size after app.quit: put the start size back.
echo "{\"state\":\"windowed\",\"bounds\":[80.0,80.0,${size%x*}.0,${size#*x}.0]}" > "$app/window.json"
in_demo nohup herdr-app >> "$dir/app.log" 2>&1 &
echo $! > "$dir/app.pid"
if wait_until 60 answers; then pass "the window answered after the restart"; else fail "the window answered after the restart"; exit 1; fi
sleep 8
compare restart

echo
if [[ $fails -eq 0 ]]; then echo "ALL PASS"; else echo "$fails FAILED"; exit 1; fi
