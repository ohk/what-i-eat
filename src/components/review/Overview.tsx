import { format, formatDistanceToNow, parseISO } from "date-fns";
import {
  AlertOctagon,
  AlertTriangle,
  ChevronRight,
  Info,
} from "lucide-react";
import { useState } from "react";
import { useUnitSystem } from "@/components/UnitToggle";
import type { AttentionItem, WeekReview, WeekSummary } from "@/lib/api";
import { formatMass, kgToLb } from "@/lib/units";
import { cn } from "@/lib/utils";
import { LOCATION_LABEL, minutesOf, signed } from "./format";

const SEVERITY = {
  high: { icon: AlertOctagon, className: "text-rose-600", label: "High" },
  medium: { icon: AlertTriangle, className: "text-amber-600", label: "Medium" },
  info: { icon: Info, className: "text-sky-600", label: "Note" },
} as const;

const CATEGORY_LABEL: Record<AttentionItem["category"], string> = {
  logging: "Logging",
  timing: "Timing",
  nutrition: "Nutrition",
  hydration: "Hydration",
  activity: "Activity",
  sleep: "Sleep",
  wellbeing: "Wellbeing",
  body: "Body",
};

export function AttentionList({
  items,
  onOpen,
}: {
  items: AttentionItem[];
  onOpen: (item: AttentionItem) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  if (!items.length) {
    return <p className="p-4 text-sm text-muted-foreground">Nothing flagged in these 7 days.</p>;
  }
  // High/medium flags always show; minor notes collapse once the list gets long.
  const major = items.filter((i) => i.severity !== "info");
  const collapsible = items.length > 6 && major.length < items.length;
  const visible = collapsible && !showAll ? items.slice(0, Math.max(major.length, 4)) : items;
  const hidden = items.length - visible.length;
  return (
    <ul>
      {visible.map((item, i) => {
        const sev = SEVERITY[item.severity];
        const Icon = sev.icon;
        const clickable = item.dates.length > 0 || item.meal_ids.length > 0;
        const content = (
          <>
            <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", sev.className)} aria-label={sev.label} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-snug">{item.title}</p>
              {item.detail && (
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{item.detail}</p>
              )}
            </div>
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
              {CATEGORY_LABEL[item.category]}
            </span>
            {clickable && <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
          </>
        );
        return (
          <li key={i} className="border-t border-border/60 first:border-t-0">
            {clickable ? (
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-muted/50"
                title="Show in food diary"
              >
                {content}
              </button>
            ) : (
              <div className="flex items-start gap-3 px-4 py-2.5">{content}</div>
            )}
          </li>
        );
      })}
      {collapsible && (
        <li className="border-t border-border/60">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="w-full px-4 py-2 text-left text-xs font-medium text-primary hover:bg-muted/50"
          >
            {showAll ? "Show fewer" : `Show ${hidden} more note${hidden === 1 ? "" : "s"}`}
          </button>
        </li>
      )}
    </ul>
  );
}

type Better = "up" | "down" | null;

function Delta({
  cur,
  prev,
  better,
  fmt,
  suffix = "",
}: {
  cur: number | null;
  prev: number | null | undefined;
  better: Better;
  fmt?: (n: number) => string;
  suffix?: string;
}) {
  if (cur == null || prev == null) return <span className="text-muted-foreground">no data for the previous 7 days</span>;
  const diff = cur - prev;
  const small = Math.abs(diff) < Math.max(Math.abs(prev) * 0.02, 0.05);
  const good = better == null || small ? null : (diff > 0) === (better === "up");
  return (
    <span className={cn(good == null ? "text-muted-foreground" : good ? "text-emerald-700" : "text-rose-700")}>
      {small ? "=" : diff > 0 ? "▲" : "▼"} {fmt ? fmt(Math.abs(diff)) : Math.abs(Math.round(diff)).toLocaleString()}
      {suffix} vs prev 7d
    </span>
  );
}

function Stat({
  label,
  value,
  unit,
  delta,
  sub,
}: {
  label: string;
  value: string;
  unit?: string;
  delta?: React.ReactNode;
  sub?: string;
}) {
  return (
    <div className="inset-group px-3.5 py-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="metric mt-1 text-2xl">
        {value}
        {unit && <span className="ml-1 text-xs font-medium text-muted-foreground">{unit}</span>}
      </p>
      {delta && <p className="text-xs tabular-nums">{delta}</p>}
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function KeyNumbers({ review }: { review: WeekReview }) {
  const s = review.summary;
  const p: Partial<WeekSummary> = review.previous?.summary ?? {};
  const unitSystem = useUnitSystem();
  const goal = (k: string) => review.goals.find((g) => g.key === k);
  const lastMin = minutesOf(s.avg_last_meal);
  const prevLastMin = minutesOf(p.avg_last_meal ?? null);

  const tiles = [
    <Stat
      key="kcal"
      label="Intake"
      value={s.avg_kcal != null ? s.avg_kcal.toLocaleString() : "—"}
      unit="kcal/day"
      delta={<Delta cur={s.avg_kcal} prev={p.avg_kcal} better={goal("kcal_max") ? "down" : null} />}
      sub={
        [
          s.macro_pct ? `P ${s.macro_pct.protein}% · C ${s.macro_pct.carb}% · F ${s.macro_pct.fat}%` : null,
          s.kcal_cap && !s.kcal_cap.enabled && s.kcal_cap.days_judged
            ? `Over ${s.kcal_cap.target.toLocaleString()} on ${s.kcal_cap.days_over}/${s.kcal_cap.days_judged} days (cap off)`
            : null,
        ]
          .filter(Boolean)
          .join(" · ") || undefined
      }
    />,
    <Stat
      key="protein"
      label="Protein"
      value={s.avg_protein_g != null ? String(s.avg_protein_g) : "—"}
      unit="g/day"
      delta={<Delta cur={s.avg_protein_g} prev={p.avg_protein_g} better="up" suffix=" g" />}
    />,
    <Stat
      key="fiber"
      label="Fiber"
      value={s.avg_fiber_g != null ? String(s.avg_fiber_g) : "—"}
      unit="g/day"
      delta={<Delta cur={s.avg_fiber_g} prev={p.avg_fiber_g} better="up" suffix=" g" />}
    />,
    <Stat
      key="veg"
      label="Veg-rich meals"
      value={s.avg_veg_meals != null ? s.avg_veg_meals.toFixed(1) : "—"}
      unit="/day"
      delta={<Delta cur={s.avg_veg_meals} prev={p.avg_veg_meals} better="up" fmt={(n) => n.toFixed(1)} />}
    />,
    <Stat
      key="last"
      label="Last meal (avg)"
      value={s.avg_last_meal ?? "—"}
      delta={
        <Delta
          cur={lastMin}
          prev={prevLastMin}
          better="down"
          fmt={(n) => `${Math.round(n)} min`}
        />
      }
      sub={`${s.late_meals} after ${s.late_cutoff}`}
    />,
    <Stat
      key="water"
      label="Water"
      value={s.avg_water_ml != null ? (s.avg_water_ml / 1000).toFixed(1) : "—"}
      unit="L/day"
      delta={<Delta cur={s.avg_water_ml} prev={p.avg_water_ml} better="up" fmt={(n) => `${(n / 1000).toFixed(1)} L`} />}
    />,
    <Stat
      key="steps"
      label="Steps"
      value={s.avg_steps != null ? s.avg_steps.toLocaleString() : "—"}
      unit="/day"
      delta={<Delta cur={s.avg_steps} prev={p.avg_steps} better="up" />}
      sub={`${s.workouts} workouts · ${s.workout_minutes} min`}
    />,
    <Stat
      key="sleep"
      label="Sleep"
      value={s.avg_sleep_h != null ? s.avg_sleep_h.toFixed(1) : "—"}
      unit="h/night"
      delta={<Delta cur={s.avg_sleep_h} prev={p.avg_sleep_h} better="up" fmt={(n) => `${n.toFixed(1)} h`} />}
    />,
    <Stat
      key="weight"
      label="Weight"
      value={review.body.end_kg != null ? formatMass(review.body.end_kg, unitSystem, 1) : "—"}
      delta={
        review.body.delta_kg != null ? (
          <span className="text-muted-foreground">
            {signed(unitSystem === "us" ? kgToLb(review.body.delta_kg) : review.body.delta_kg, 1)}{" "}
            {unitSystem === "us" ? "lb" : "kg"} in 7 days
          </span>
        ) : undefined
      }
      sub={
        review.body.source === "inbody" && review.body.latest_inbody
          ? `InBody ${format(parseISO(review.body.latest_inbody.measured_at), "MMM d")}`
          : review.body.waist_cm != null
            ? `Waist ${review.body.waist_cm} cm`
            : review.body.source === "phone"
              ? "Scale"
              : undefined
      }
    />,
    <Stat
      key="logging"
      label="Logging"
      value={`${s.days_logged}/${s.days_elapsed}`}
      unit="days"
      sub={`${s.meals_total} meals · ${s.meals_analyzed} estimated${s.skipped_meals ? ` · ${s.skipped_meals} skipped` : ""}`}
    />,
  ];

  return <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">{tiles}</div>;
}

const SCALE_ROWS = [
  { key: "energy", label: "Energy", better: "up" },
  { key: "mood", label: "Mood", better: "up" },
  { key: "stress", label: "Stress", better: "down" },
  { key: "hunger", label: "Hunger", better: null },
  { key: "cravings", label: "Cravings", better: "down" },
  { key: "digestion", label: "Digestion", better: "up" },
  { key: "sleep_quality", label: "Sleep quality", better: "up" },
] as const;

function ScaleBar({ value }: { value: number }) {
  return (
    <div className="flex gap-0.5" aria-hidden>
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className={cn("h-2 w-4 rounded-sm", i <= Math.round(value) ? "bg-primary" : "bg-muted")}
        />
      ))}
    </div>
  );
}

export function WellbeingCard({ review }: { review: WeekReview }) {
  const c = review.summary.checkins;
  const ctx = review.summary.context;
  const rows = SCALE_ROWS.filter((r) => c[r.key] != null);
  const locations = Object.entries(ctx.locations).sort((a, b) => b[1] - a[1]);

  if (!c.days && !ctx.meals_with_context) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        No daily check-ins or meal context in these 7 days. The client's agent can record energy,
        stress, digestion, hunger and where meals were eaten.
      </p>
    );
  }

  return (
    <div className="grid gap-5 p-4 md:grid-cols-2">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Daily check-ins · {c.days} day{c.days === 1 ? "" : "s"}
        </p>
        {rows.length ? (
          <dl className="space-y-1.5">
            {rows.map((r) => (
              <div key={r.key} className="flex items-center justify-between gap-3 text-sm">
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd className="flex items-center gap-2 tabular-nums">
                  <ScaleBar value={c[r.key] ?? 0} />
                  <span className="w-8 text-right font-medium">{c[r.key]?.toFixed(1)}</span>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">No check-ins.</p>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
          {c.alcohol_drinks != null && (
            <span className="rounded-full bg-muted px-2 py-0.5">Alcohol {c.alcohol_drinks} drink{c.alcohol_drinks === 1 ? "" : "s"}</span>
          )}
          {c.avg_caffeine_mg != null && (
            <span className="rounded-full bg-muted px-2 py-0.5">Caffeine ~{c.avg_caffeine_mg} mg/day</span>
          )}
          {c.symptoms.map((s) => (
            <span key={s.name} className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-900">
              {s.name}
              {s.count > 1 ? ` ×${s.count}` : ""}
            </span>
          ))}
          {c.supplements.map((s) => (
            <span key={s} className="rounded-full border border-border px-2 py-0.5">
              {s}
            </span>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Meal context · {ctx.meals_with_context} meal{ctx.meals_with_context === 1 ? "" : "s"}
        </p>
        {ctx.meals_with_context ? (
          <dl className="space-y-1.5 text-sm">
            {ctx.avg_hunger_before != null && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Hunger before eating</dt>
                <dd className="flex items-center gap-2 tabular-nums">
                  <ScaleBar value={ctx.avg_hunger_before} />
                  <span className="w-8 text-right font-medium">{ctx.avg_hunger_before.toFixed(1)}</span>
                </dd>
              </div>
            )}
            {ctx.avg_fullness_after != null && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Fullness after</dt>
                <dd className="flex items-center gap-2 tabular-nums">
                  <ScaleBar value={ctx.avg_fullness_after} />
                  <span className="w-8 text-right font-medium">{ctx.avg_fullness_after.toFixed(1)}</span>
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Eaten out / takeout</dt>
              <dd className="font-medium tabular-nums">{ctx.eating_out_meals} meals</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">No context recorded.</p>
        )}
        {locations.length > 0 && (
          <div className="mt-3 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {locations.map(([loc, n], i) => (
              <div
                key={loc}
                className={["bg-sky-500", "bg-amber-500", "bg-rose-500", "bg-violet-500", "bg-emerald-500", "bg-slate-400", "bg-slate-300"][i % 7]}
                style={{ flex: n }}
              />
            ))}
          </div>
        )}
        {locations.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {locations.map(([loc, n], i) => (
              <span key={loc} className="flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", ["bg-sky-500", "bg-amber-500", "bg-rose-500", "bg-violet-500", "bg-emerald-500", "bg-slate-400", "bg-slate-300"][i % 7])} />
                {LOCATION_LABEL[loc] ?? loc} {n}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ReflectionCard({ review }: { review: WeekReview }) {
  const r = review.review.client_reflection;
  if (!r) {
    return <p className="p-4 text-sm text-muted-foreground">The client hasn't written a reflection for these 7 days yet.</p>;
  }
  const rows: [string, string | null][] = [
    ["Went well", r.wins],
    ["Struggled with", r.struggles],
    ["Focus for next week", r.focus_next],
  ];
  return (
    <div className="space-y-3 p-4">
      {r.adherence_self != null && (
        <p className="text-sm">
          <span className="text-muted-foreground">Self-rated adherence </span>
          <span className="font-semibold">{r.adherence_self}/5</span>
        </p>
      )}
      {rows
        .filter(([, v]) => v)
        .map(([label, v]) => (
          <div key={label}>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{v}</p>
          </div>
        ))}
      {review.review.client_reflection_at && (
        <p className="text-xs text-muted-foreground">
          Written {formatDistanceToNow(parseISO(review.review.client_reflection_at), { addSuffix: true })}
        </p>
      )}
    </div>
  );
}
