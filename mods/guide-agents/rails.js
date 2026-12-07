// The status rails of the Agents list: a run is neighbours that share one rank, and each run gets one 2 px rail.

// The status a rank stands for; rank 0 is an agent with no known status.
export const RANK_STATUS = { 0: "unknown", 1: "idle", 2: "working", 3: "done", 4: "blocked" };

// Splits `members` into runs of neighbours with one rank, in order. A rank that comes back starts a new run.
export function railRuns(members, rankOf) {
  const runs = [];
  for (const m of members) {
    const rank = rankOf(m);
    if (runs.at(-1)?.rank === rank) runs.at(-1).members.push(m);
    else runs.push({ rank, members: [m] });
  }
  return runs;
}
