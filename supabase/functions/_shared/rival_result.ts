// supabase/functions/_shared/rival_result.ts
// Pure formatter: a resolved result row -> display strings for the duel scoreboard.
// No I/O, no DOM. Falls back to legacy "BEAT THE AI / Lost this time" text when the
// rival name or the AI return is missing (old rows).

export interface RivalResultInput {
  rival_name: string | null;
  my_return: number | null; // game_daily_result.avg_return_pct
  ai_return: number | null; // game_daily_result.ai_avg_return_pct
  beat_ai: boolean;
}
export interface RivalResultDisplay {
  has_scoreboard: boolean;
  rival_name: string;
  you_pct: string;   // e.g. "+2.04%"
  rival_pct: string; // e.g. "+1.52%"
  verdict: string;   // e.g. "🏆 BEAT BearBot-EN" / "😖 Lost this time"
  margin: string;    // e.g. "(+0.52%p)" / "(−0.52%p)"
}

function pctStr(n: number): string {
  return (n >= 0 ? "+" : "") + n.toFixed(2) + "%";
}

export function formatRivalResult(input: RivalResultInput): RivalResultDisplay {
  const { rival_name, my_return, ai_return, beat_ai } = input;
  if (rival_name == null || my_return == null || ai_return == null) {
    return {
      has_scoreboard: false,
      rival_name: "",
      you_pct: "",
      rival_pct: "",
      verdict: beat_ai ? "🏆 BEAT THE AI" : "Lost this time",
      margin: "",
    };
  }
  const m = Math.round((my_return - ai_return) * 100) / 100;
  const margin = "(" + (m >= 0 ? "+" : "−") + Math.abs(m).toFixed(2) + "%p)";
  return {
    has_scoreboard: true,
    rival_name,
    you_pct: pctStr(my_return),
    rival_pct: pctStr(ai_return),
    verdict: beat_ai ? "🏆 BEAT " + rival_name : "😖 Lost this time",
    margin,
  };
}
