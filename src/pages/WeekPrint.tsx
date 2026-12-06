import { format, parseISO } from "date-fns";
import { Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AuthPhoto } from "@/components/AuthPhoto";
import { Button } from "@/components/ui/button";
import { fmtGoalTarget, fmtGoalValue, weekday } from "@/components/review/format";
import { getWeekReview, type WeekReview } from "@/lib/api";
import { getUnitSystem } from "@/lib/units";

const LB = 2.20462;

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 mt-6 break-after-avoid border-b border-neutral-300 pb-1 text-base font-semibold">{children}</h2>;
}

/**
 * Printable weekly report (print → "Save as PDF"): totals, goals, plan,
 * flags, body, check-ins, notes and every meal with its photo.
 */
export function WeekPrintPage() {
  const [params] = useSearchParams();
  const [review, setReview] = useState<WeekReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lb = getUnitSystem() === "us";
  const kg = (v: number | null | undefined) => (v == null ? "—" : lb ? `${(v * LB).toFixed(1)} lb` : `${v.toFixed(1)} kg`);

  useEffect(() => {
    getWeekReview(params.get("week") ?? undefined)
      .then(setReview)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, [params]);

  useEffect(() => {
    if (!review) return;
    document.title = `Week review ${review.week_start} – ${review.week_end}`;
    if (params.get("auto") === "1") setTimeout(() => window.print(), 1500);
  }, [review, params]);

  if (error) return <p className="p-8 text-sm text-red-700">{error}</p>;
  if (!review) return <p className="p-8 text-sm text-neutral-500">Preparing the report…</p>;

  const s = review.summary;
  const days = review.days.filter((d) => !d.is_future);
  const r = review.review;
  const refl = r.client_reflection;

  return (
    <div className="print-report mx-auto max-w-[800px] bg-white px-8 py-6 text-[13px] leading-snug text-neutral-900">
      <style>{`
        @page { size: A4; margin: 14mm; }
        @media print { .no-print { display: none !important; } body { background: white !important; } .print-report { padding: 0; max-width: none; } }
        .print-report table { width: 100%; border-collapse: collapse; }
        .print-report th, .print-report td { border-bottom: 1px solid #e5e5e5; padding: 3px 4px; text-align: left; vertical-align: top; }
        .print-report th { font-weight: 600; color: #525252; font-size: 11px; }
        .avoid-break { break-inside: avoid; }
      `}</style>

      <div className="no-print mb-4 flex items-center justify-between gap-2">
        <Link to={`/review${params.get("week") ? `?week=${params.get("week")}` : ""}`} className="text-sm underline">
          ← Back to the review
        </Link>
        <Button className="gap-1.5 rounded-full" onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> Print / Save as PDF
        </Button>
      </div>

      <header>
        <p className="text-xs text-neutral-500">What I Ate · weekly report · generated {format(new Date(), "MMM d, yyyy HH:mm")}</p>
        <h1 className="text-2xl font-bold">
          {format(parseISO(review.week_start), "MMM d")} – {format(parseISO(review.week_end), "MMM d, yyyy")}
        </h1>
        <p className="text-xs text-neutral-500">
          Times in {review.timezone}. Nutrition is an AI estimate from photos/descriptions unless marked corrected.
        </p>
      </header>

      <H>Summary</H>
      <table>
        <tbody>
          <tr>
            <td>Days logged</td>
            <td>
              {s.days_logged}/{s.days_elapsed} · {s.meals_total} meals ({s.meals_analyzed} estimated, {s.skipped_meals} skipped)
            </td>
            <td>Goals met</td>
            <td>
              {s.goal_score.met}/{s.goal_score.evaluated} goal-days{s.goal_score.pct != null ? ` (${s.goal_score.pct}%)` : ""}
              {s.goal_score.no_data ? ` · ${s.goal_score.no_data} no data` : ""}
            </td>
          </tr>
          <tr>
            <td>Calories</td>
            <td>
              {s.avg_kcal?.toLocaleString() ?? "—"} kcal/day
              {s.macro_pct ? ` · P ${s.macro_pct.protein}% C ${s.macro_pct.carb}% F ${s.macro_pct.fat}%` : ""}
            </td>
            <td>Protein / fiber</td>
            <td>
              {s.avg_protein_g ?? "—"} g · {s.avg_fiber_g ?? "—"} g per day
            </td>
          </tr>
          <tr>
            <td>Water</td>
            <td>{s.avg_water_ml != null ? `${(s.avg_water_ml / 1000).toFixed(1)} L/day (${s.water_days_logged} days logged)` : "not logged"}</td>
            <td>Steps / sleep</td>
            <td>
              {s.avg_steps?.toLocaleString() ?? "—"} · {s.avg_sleep_h != null ? `${s.avg_sleep_h} h` : "—"}
            </td>
          </tr>
          <tr>
            <td>Weight</td>
            <td>
              {review.body.end_kg != null ? kg(review.body.end_kg) : kg(review.body.last_weight?.kg)}
              {review.body.delta_kg != null ? ` (${review.body.delta_kg > 0 ? "+" : ""}${lb ? (review.body.delta_kg * LB).toFixed(1) : review.body.delta_kg} ${lb ? "lb" : "kg"})` : ""}
            </td>
            <td>Latest InBody</td>
            <td>
              {review.body.latest_inbody
                ? `${format(parseISO(review.body.latest_inbody.measured_at), "MMM d")} · ${kg(review.body.latest_inbody.weight_kg)} · muscle ${kg(review.body.latest_inbody.skeletal_muscle_mass_kg)} · fat ${review.body.latest_inbody.body_fat_percent ?? "—"}%`
                : "—"}
            </td>
          </tr>
        </tbody>
      </table>

      <H>Goals</H>
      <table>
        <thead>
          <tr>
            <th>Goal</th>
            {days.map((d) => (
              <th key={d.date}>{weekday(d.date)}</th>
            ))}
            <th>Met</th>
          </tr>
        </thead>
        <tbody>
          {review.goals.map((g) => (
            <tr key={g.key}>
              <td>
                {g.label} <span className="text-neutral-500">{fmtGoalTarget(g)}</span>
              </td>
              {days.map((d) => {
                const st = d.goals[g.key];
                return (
                  <td key={d.date} className={st?.met === false ? "text-red-700" : st?.met ? "text-emerald-700" : "text-neutral-400"}>
                    {g.period === "week" ? "" : st?.value != null ? fmtGoalValue(g, st.value) : "–"}
                  </td>
                );
              })}
              <td className="font-semibold">
                {g.met}/{g.evaluated}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {review.plan && review.plan.templates.length > 0 && (
        <>
          <H>Meal plan</H>
          {review.plan.templates.map((t) => (
            <p key={t.meal_type}>
              <span className="font-medium">{t.title ?? t.meal_type}</span> ({t.targets}): hit {t.hit} of {t.judged} days
              {t.no_meal ? `, not logged ${t.no_meal}` : ""}
            </p>
          ))}
          {review.plan.limit.some((f) => f.count) && (
            <p>Limit-list foods: {review.plan.limit.filter((f) => f.count).map((f) => `${f.term} ×${f.count}`).join(", ")}</p>
          )}
        </>
      )}

      {review.summary.logging && review.summary.logging.days > 0 && (
        <>
          <H>Logging adherence</H>
          <p>
            {review.summary.logging.pct}% — {review.summary.logging.logged} logged + {review.summary.logging.skipped} skipped of{" "}
            {review.summary.logging.expected} expected meals ({review.summary.logging.expected_per_day}/day), {review.summary.logging.missing} missing.
          </p>
        </>
      )}

      {review.habits && review.habits.length > 0 && (
        <>
          <H>Habits</H>
          <table>
            <thead>
              <tr>
                <th>Habit</th>
                {days.map((d) => (
                  <th key={d.date}>{weekday(d.date)}</th>
                ))}
                <th>Done</th>
                <th>Streak</th>
              </tr>
            </thead>
            <tbody>
              {review.habits.map((h) => (
                <tr key={h.key}>
                  <td>{h.label}</td>
                  {days.map((d) => {
                    const x = h.days.find((y) => y.date === d.date)?.done;
                    return (
                      <td key={d.date} className={x === true ? "text-emerald-700" : x === false ? "text-red-700" : "text-neutral-400"}>
                        {x === true ? "✓" : x === false ? "✗" : "–"}
                      </td>
                    );
                  })}
                  <td className="font-semibold">
                    {h.hits}/{h.target_days}
                  </td>
                  <td>{h.streak}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {review.medications && review.medications.length > 0 && (
        <>
          <H>Medications & supplements</H>
          {review.medications.map((m) => (
            <p key={m.id}>
              <span className="font-medium">{m.name}</span>
              {m.dose ? ` ${m.dose}` : ""} · {m.started_on} → {m.ended_on ?? "ongoing"}
              {m.notes ? ` · ${m.notes}` : ""}
            </p>
          ))}
        </>
      )}

      {review.attention.length > 0 && (
        <>
          <H>Needs attention</H>
          <ul className="list-disc pl-5">
            {review.attention.map((a, i) => (
              <li key={i} className="avoid-break">
                <span className="font-medium">{a.title}</span>
                {a.detail && <span className="text-neutral-600"> — {a.detail}</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      {days.some((d) => d.checkin) && (
        <>
          <H>Daily check-ins (1-5)</H>
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>Energy</th>
                <th>Mood</th>
                <th>Stress</th>
                <th>Hunger</th>
                <th>Cravings</th>
                <th>Digestion</th>
                <th>Sleep q.</th>
                <th>Alcohol</th>
                <th>Symptoms / note</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <td>{weekday(d.date)}</td>
                  {d.checkin ? (
                    <>
                      <td>{d.checkin.energy ?? "–"}</td>
                      <td>{d.checkin.mood ?? "–"}</td>
                      <td>{d.checkin.stress ?? "–"}</td>
                      <td>{d.checkin.hunger ?? "–"}</td>
                      <td>{d.checkin.cravings ?? "–"}</td>
                      <td>{d.checkin.digestion ?? "–"}</td>
                      <td>{d.checkin.sleep_quality ?? "–"}</td>
                      <td>{d.checkin.alcohol_drinks ?? "–"}</td>
                      <td>{[d.checkin.symptoms.join(", "), d.checkin.note].filter(Boolean).join(" · ")}</td>
                    </>
                  ) : (
                    <td colSpan={9} className="text-neutral-400">
                      no check-in
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {(r.dietitian_note || refl || r.ai_summary) && (
        <>
          <H>Notes</H>
          {r.dietitian_note && (
            <p className="mb-2 whitespace-pre-wrap">
              <span className="font-semibold">Dietitian: </span>
              {r.dietitian_note}
            </p>
          )}
          {refl && (
            <p className="mb-2">
              <span className="font-semibold">Client's reflection: </span>
              {[refl.wins && `Wins: ${refl.wins}`, refl.struggles && `Struggles: ${refl.struggles}`, refl.focus_next && `Next: ${refl.focus_next}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {r.ai_summary && (
            <p className="text-neutral-700">
              <span className="font-semibold">AI summary: </span>
              {r.ai_summary.headline}
            </p>
          )}
        </>
      )}

      <H>Meals</H>
      {days.map((d) => (
        <div key={d.date} className="mb-3">
          <p className="break-after-avoid font-semibold">
            {format(parseISO(d.date), "EEEE, MMM d")}
            <span className="font-normal text-neutral-500">
              {" "}
              · {d.analyzed_meals ? `${d.intake_complete === false && !d.is_today ? "≥" : ""}${d.totals.kcal.toLocaleString()} kcal, ${d.totals.protein_g} g protein` : "no estimates"}
              {d.water_ml != null ? ` · water ${(d.water_ml / 1000).toFixed(1)} L` : ""}
              {d.is_today ? " · today, in progress" : ""}
            </span>
          </p>
          {d.meals.length === 0 && <p className="text-neutral-400">Nothing logged.</p>}
          {d.meals.map((m) => (
            <div key={m.id} className="avoid-break flex gap-3 border-b border-neutral-200 py-1.5">
              {m.photos[0] ? (
                <AuthPhoto id={m.photos[0].id} rotation={m.photos[0].rotation} className="h-16 w-16 shrink-0 rounded object-cover" loadingClassName="h-16 w-16 shrink-0 rounded bg-neutral-100" />
              ) : (
                <div className="h-16 w-16 shrink-0 rounded bg-neutral-100" />
              )}
              <div className="min-w-0 flex-1">
                <p>
                  <span className="font-medium">
                    {m.local_time} {m.meal_type}
                  </span>
                  {m.skipped && " — skipped"}
                  {m.kcal != null && (
                    <span className="text-neutral-600">
                      {" "}
                      · {m.kcal} kcal · P {m.protein_g ?? "–"} C {m.carb_g ?? "–"} F {m.fat_g ?? "–"} g
                      {m.nutrition_source && m.nutrition_source !== "ai" ? ` (corrected by ${m.nutrition_source})` : ""}
                      {m.confidence === "low" ? " (low confidence)" : ""}
                      {m.shared ? ` (shared dish, ${Math.round(m.shared.share_pct)}%)` : ""}
                      {m.estimate_source === "barcode" ? " (from label)" : m.labels?.length ? ` (+${m.labels.length} packaged from label)` : ""}
                    </span>
                  )}
                </p>
                {(m.description || m.items.length > 0) && <p className="text-neutral-700">{m.description ?? m.items.join(", ")}</p>}
                {m.user_notes && <p className="text-neutral-600">Client: {m.user_notes}</p>}
                {m.dietitian_notes && <p className="text-neutral-600">Dietitian: {m.dietitian_notes}</p>}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
