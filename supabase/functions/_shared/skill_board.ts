// supabase/functions/_shared/skill_board.ts
// Pure aggregation for the "Win vs AI" skill leaderboard.
// Ranks human players by beat-AI win rate; accuracy is a column + tiebreaker.
// No I/O — caller supplies raw rows so this is fully unit-testable.

export const SKILL_MIN_ROUNDS = 3;

export interface SkillResultRow {
  player_id: string;
  beat_ai: boolean;
  correct_count: number;
  picks_count: number;
}
export interface SkillPlayer {
  id: string;
  display_name: string | null;
  level: number | null;
}
export interface SkillRow {
  rank: number;
  is_ai: false;
  display_name: string;
  level: number;
  win_rate: number; // 0..100, integer
  accuracy: number; // 0..100, integer
  wins: number;
  rounds: number;
}
export interface SkillMe {
  rank: number | null; // null when below the gate
  display_name: string;
  win_rate: number;
  accuracy: number;
  wins: number;
  rounds: number;
  needs: number; // rounds still required to qualify (0 once qualified)
}
export interface SkillBoard {
  rows: SkillRow[];
  me: SkillMe | null;
}

interface Agg { rounds: number; wins: number; correct: number; picks: number; }

const winRateOf = (a: Agg): number => Math.round((a.wins / a.rounds) * 100);
const accuracyOf = (a: Agg): number => (a.picks > 0 ? Math.round((a.correct / a.picks) * 100) : 0);

export function buildSkillBoard(
  results: SkillResultRow[],
  players: SkillPlayer[],
  opts: { limit: number; mePlayerId?: string | null },
): SkillBoard {
  // 1. aggregate per player
  const agg = new Map<string, Agg>();
  for (const r of results) {
    const a = agg.get(r.player_id) ?? { rounds: 0, wins: 0, correct: 0, picks: 0 };
    a.rounds += 1;
    if (r.beat_ai) a.wins += 1;
    a.correct += r.correct_count;
    a.picks += r.picks_count;
    agg.set(r.player_id, a);
  }

  // 2. player lookup
  const pmap = new Map<string, SkillPlayer>();
  for (const p of players) pmap.set(p.id, p);

  // 3. qualified entries (rounds >= gate)
  const entries = [...agg.entries()]
    .filter(([, a]) => a.rounds >= SKILL_MIN_ROUNDS)
    .map(([pid, a]) => ({
      pid,
      name: pmap.get(pid)?.display_name || "Trader",
      level: pmap.get(pid)?.level || 1,
      win_rate: winRateOf(a),
      accuracy: accuracyOf(a),
      wins: a.wins,
      rounds: a.rounds,
    }));

  // 4. sort: win_rate desc, accuracy desc, rounds desc, pid asc (deterministic)
  entries.sort((x, y) =>
    y.win_rate - x.win_rate ||
    y.accuracy - x.accuracy ||
    y.rounds - x.rounds ||
    (x.pid < y.pid ? -1 : x.pid > y.pid ? 1 : 0)
  );

  // 5. assign global ranks, then slice to limit
  const ranked = entries.map((e, i) => ({ ...e, rank: i + 1 }));
  const rows: SkillRow[] = ranked.slice(0, opts.limit).map((e) => ({
    rank: e.rank,
    is_ai: false,
    display_name: e.name,
    level: e.level,
    win_rate: e.win_rate,
    accuracy: e.accuracy,
    wins: e.wins,
    rounds: e.rounds,
  }));

  // 6. caller row (pin-my-rank / gate prompt)
  let me: SkillMe | null = null;
  const mePid = opts.mePlayerId;
  if (mePid) {
    const a = agg.get(mePid);
    const rounds = a?.rounds ?? 0;
    const name = pmap.get(mePid)?.display_name || "You";
    if (a && rounds >= SKILL_MIN_ROUNDS) {
      const entry = ranked.find((e) => e.pid === mePid)!;
      me = {
        rank: entry.rank, display_name: name,
        win_rate: entry.win_rate, accuracy: entry.accuracy,
        wins: entry.wins, rounds: entry.rounds, needs: 0,
      };
    } else {
      me = {
        rank: null, display_name: name,
        win_rate: a ? winRateOf(a) : 0,
        accuracy: a ? accuracyOf(a) : 0,
        wins: a?.wins ?? 0, rounds,
        needs: SKILL_MIN_ROUNDS - rounds,
      };
    }
  }

  return { rows, me };
}
