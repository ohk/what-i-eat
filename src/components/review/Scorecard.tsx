import { Check, Minus, X } from "lucide-react";
import type { GoalWeek, WeekDayReview, WeekReview } from "@/lib/api";
import { cn } from "@/lib/utils";
import { fmtGoalTarget, fmtGoalValue, weekday } from "./format";

function DayDot({
  goal,
  day,
}: {
  goal: GoalWeek;
  day: WeekDayReview;
}) {
  const status = day.goals[goal.key];
  const label = `${weekday(day.date, "EEE MMM d")}: ${
    status?.value != null ? fmtGoalValue(goal, status.value) : "no data"
  }`;
  if (day.is_future) {
    return <span className="mx-auto block h-6 w-6 rounded-full border border-dashed border-border" aria-label={`${label} (upcoming)`} />;
  }
  if (!status || status.value == null) {
    return (
      <span className="mx-auto flex h-6 w-6 items-center justify-center rounded-full bg-muted text-muted-foreground" title={label} aria-label={label}>
        <Minus className="h-3 w-3" />
      </span>
    );
  }
  if (status.met == null) {
    // Today: show progress so far, not a verdict.
    return (
      <span className="mx-auto flex h-6 w-6 items-center justify-center rounded-full border-2 border-dashed border-primary/60 text-[9px] font-bold text-primary" title={`${label} (today, in progress)`} aria-label={`${label} (in progress)`}>
        …
      </span>
    );
  }
  return (
    <span
      className={cn(
        "mx-auto flex h-6 w-6 items-center justify-center rounded-full text-white",
        status.met ? "bg-emerald-500" : "bg-rose-500",
      )}
      title={label}
      aria-label={`${label} — ${status.met ? "met" : "missed"}`}
    >
      {status.met ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <X className="h-3.5 w-3.5" strokeWidth={3} />}
    </span>
  );
}

function Ratio({ met, evaluated }: { met: number; evaluated: number }) {
  if (!evaluated) return <span className="text-muted-foreground">—</span>;
  const pct = met / evaluated;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="font-semibold tabular-nums">
        {met}/{evaluated}
      </span>
      <span className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-muted sm:block">
        <span
          className={cn("block h-full rounded-full", pct >= 0.7 ? "bg-emerald-500" : pct >= 0.4 ? "bg-amber-500" : "bg-rose-500")}
          style={{ width: `${pct * 100}%` }}
        />
      </span>
    </span>
  );
}

function Trend({ goal }: { goal: GoalWeek }) {
  const p = goal.prev;
  if (!p || !p.evaluated || !goal.evaluated) {
    return <span className="text-xs text-muted-foreground">{p && p.evaluated ? `${p.met}/${p.evaluated}` : "—"}</span>;
  }
  const diff = goal.met / goal.evaluated - p.met / p.evaluated;
  const tone = Math.abs(diff) < 0.05 ? "text-muted-foreground" : diff > 0 ? "text-emerald-700" : "text-rose-700";
  return (
    <span className={cn("text-xs tabular-nums", tone)} title={`Previous 7 days ${p.met}/${p.evaluated}`}>
      {Math.abs(diff) < 0.05 ? "=" : diff > 0 ? "▲" : "▼"} {p.met}/{p.evaluated}
    </span>
  );
}

function WeekGoalBar({ goal }: { goal: GoalWeek }) {
  const value = goal.value ?? 0;
  const pct = Math.min(1, goal.target ? value / goal.target : 0);
  const over = goal.direction === "max" && value > goal.target;
  const done = goal.direction === "min" && value >= goal.target;
  return (
    <div className="flex items-center gap-2 px-1">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", over ? "bg-rose-500" : done ? "bg-emerald-500" : "bg-primary/70")}
          style={{ width: `${pct * 100}%` }}
        />
      </div>
      <span className="w-16 text-right text-xs tabular-nums text-muted-foreground">
        {goal.value != null ? `${fmtGoalValue(goal, goal.value)} of ${goal.target}` : "no data"}
      </span>
    </div>
  );
}

export function GoalScorecard({ review }: { review: WeekReview }) {
  const days = review.days;
  if (!review.goals.length) {
    return <p className="p-4 text-sm text-muted-foreground">No goals enabled. Set targets in the Goals tab.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[680px] border-collapse text-sm">
        <thead>
          <tr className="text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
            <th className="w-44 py-2 pl-4 text-left font-medium">Goal</th>
            {days.map((d) => (
              <th key={d.date} className={cn("w-10 py-2 text-center font-medium", d.is_today && "text-primary")}>
                {weekday(d.date, "EEEEE")}
              </th>
            ))}
            <th className="w-32 py-2 pl-4 text-left font-medium">Met</th>
            <th className="w-24 py-2 pl-2 text-left font-medium">Avg</th>
            <th className="py-2 pl-2 pr-4 text-left font-medium">Prev 7 days</th>
          </tr>
        </thead>
        <tbody>
          {review.goals.map((g) => (
            <tr key={g.key} className="border-t border-border/60">
              <td className="py-2 pl-4 pr-2">
                <p className="font-medium leading-tight">{g.short}</p>
                <p className="text-xs text-muted-foreground">{fmtGoalTarget(g)}{g.period === "week" ? " / 7 days" : ""}</p>
              </td>
              {g.period === "day" ? (
                days.map((d) => (
                  <td key={d.date} className="py-2 text-center">
                    <DayDot goal={g} day={d} />
                  </td>
                ))
              ) : (
                <td colSpan={days.length} className="py-2">
                  <WeekGoalBar goal={g} />
                </td>
              )}
              <td className="py-2 pl-4">
                {g.period === "week" && g.in_progress ? (
                  <span className="text-xs text-muted-foreground">in progress</span>
                ) : (
                  <>
                    <Ratio met={g.met} evaluated={g.evaluated} />
                    {g.no_data > 0 && (
                      <span className="block text-[0.6875rem] text-muted-foreground" title="Days with no input to judge — neither met nor missed">
                        {g.no_data} {g.period === "day" ? `day${g.no_data === 1 ? "" : "s"}` : ""} no data
                      </span>
                    )}
                  </>
                )}
              </td>
              <td className="py-2 pl-2 text-xs tabular-nums text-muted-foreground">
                {g.period === "day" ? fmtGoalValue(g, g.value, true) : ""}
              </td>
              <td className="py-2 pl-2 pr-4">
                <Trend goal={g} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Big "how did it go" number: share of goal-days met, vs the previous 7 days. */
export function GoalScore({ review }: { review: WeekReview }) {
  const s = review.summary.goal_score;
  const prev = review.previous?.summary.goal_score.pct ?? null;
  const pct = s.pct;
  const diff = pct != null && prev != null ? pct - prev : null;
  const radius = 34;
  const circ = 2 * Math.PI * radius;
  const tone = pct == null ? "text-muted-foreground" : pct >= 70 ? "text-emerald-500" : pct >= 45 ? "text-amber-500" : "text-rose-500";
  return (
    <div className="flex items-center gap-4">
      <div className="relative h-20 w-20 shrink-0">
        <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90" aria-hidden>
          <circle cx="40" cy="40" r={radius} className="fill-none stroke-muted" strokeWidth="8" />
          <circle
            cx="40"
            cy="40"
            r={radius}
            className={cn("fill-none stroke-current", tone)}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${((pct ?? 0) / 100) * circ} ${circ}`}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-xl font-bold tabular-nums">
          {pct != null ? `${pct}%` : "—"}
        </span>
      </div>
      <div>
        <p className="text-sm font-semibold">Goals met</p>
        <p className="text-xs text-muted-foreground">
          {s.met} of {s.evaluated} goal-days
          {s.no_data > 0 && <span title="Missing input (no health sync, analysis or log) — not counted as missed"> · {s.no_data} no data</span>}
        </p>
        {diff != null && (
          <p className={cn("mt-0.5 text-xs font-medium", diff > 2 ? "text-emerald-700" : diff < -2 ? "text-rose-700" : "text-muted-foreground")}>
            {diff > 0 ? "▲" : diff < 0 ? "▼" : "="} {Math.abs(diff)} pts vs previous 7 days ({prev}%)
          </p>
        )}
      </div>
    </div>
  );
}
