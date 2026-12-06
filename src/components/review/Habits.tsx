import { formatDistanceToNow, parseISO } from "date-fns";
import { Check, Flame, Minus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getHabits, getRole, saveHabits, type Habit, type HabitKey, type HabitWeek, type HabitsResponse } from "@/lib/api";
import { cn } from "@/lib/utils";
import { weekday } from "./format";

const TITLE: Record<HabitKey, string> = {
  protein_breakfast: "Protein at breakfast",
  no_food_after: "Nothing after a set time",
  water_before_noon: "Water before noon",
  veg_lunch_dinner: "Vegetable-rich lunch and dinner",
  no_dessert: "No dessert",
  daily_checkin: "Daily check-in",
};

/** Habit (streak) goals editor: a yes/no rule per day and a days-per-week target. */
export function HabitsEditor({ onSaved }: { onSaved: () => void }) {
  const role = getRole();
  const canEdit = role === "dietitian" || role === "owner";
  const [data, setData] = useState<HabitsResponse | null>(null);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [reason, setReason] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getHabits()
      .then((d) => {
        setData(d);
        setHabits(d.habits);
      })
      .catch((e) => setError(e.message));
  }, []);

  if (!data) return error ? <p className="text-sm text-destructive">{error}</p> : null;
  const set = (key: HabitKey, patch: Partial<Habit>) => {
    setHabits((hs) => hs.map((h) => (h.key === key ? { ...h, ...patch } : h)));
    setDirty(true);
  };
  const desc = (k: HabitKey) => data.definitions.find((d) => d.key === k)?.description ?? "";

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const d = await saveHabits(habits, reason.trim() || undefined);
      setData(d);
      setHabits(d.habits);
      setDirty(false);
      setReason("");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-muted-foreground">
        Habits are yes/no each day, with a target number of days out of 7 and a running streak, e.g. "protein at
        breakfast, 5 of 7 days". The client's agent coaches the streak.
        {data.updated_at && ` Last changed ${formatDistanceToNow(parseISO(data.updated_at), { addSuffix: true })} by the ${data.updated_by}.`}
      </p>
      <fieldset disabled={!canEdit} className="inset-group">
        {habits.map((h) => (
          <div key={h.key} className="flex flex-wrap items-center gap-3 border-t border-border/60 px-4 py-3 first:border-t-0">
            <label className="flex min-w-[220px] flex-1 items-start gap-3">
              <input type="checkbox" checked={h.enabled} onChange={(e) => set(h.key, { enabled: e.target.checked })} className="mt-1 h-4 w-4 accent-primary" />
              <span>
                <span className="block font-medium">{TITLE[h.key]}</span>
                <span className="block text-xs text-muted-foreground">{desc(h.key)}</span>
              </span>
            </label>
            {h.grams !== undefined && (
              <label className="flex items-center gap-1 text-sm">
                ≥ <Input type="number" value={h.grams} onChange={(e) => set(h.key, { grams: Number(e.target.value) })} className="h-8 w-16" /> g
              </label>
            )}
            {h.ml !== undefined && (
              <label className="flex items-center gap-1 text-sm">
                <Input type="number" step={100} value={h.ml} onChange={(e) => set(h.key, { ml: Number(e.target.value) })} className="h-8 w-20" /> ml
              </label>
            )}
            {h.time !== undefined && (
              <label className="flex items-center gap-1 text-sm">
                {h.key === "no_dessert" ? "after" : "by"}
                <Input type="time" value={h.time ?? ""} onChange={(e) => set(h.key, { time: e.target.value || null })} className="h-8 w-28" />
              </label>
            )}
            <label className="flex items-center gap-1 text-sm">
              <Input type="number" min={1} max={7} value={h.target_days} onChange={(e) => set(h.key, { target_days: Number(e.target.value) })} className="h-8 w-14" />
              of 7 days
            </label>
          </div>
        ))}
      </fieldset>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {canEdit && dirty && (
        <div className="flex flex-wrap items-center gap-2">
          <Input placeholder="Why (optional), shown to the client" value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 max-w-md" />
          <Button className="rounded-full" disabled={saving} onClick={save}>
            {saving ? "Saving…" : "Save habits"}
          </Button>
        </div>
      )}
    </div>
  );
}

function DayMark({ done, date }: { done: boolean | null; date: string }) {
  return (
    <span
      title={`${weekday(date)}: ${done === true ? "done" : done === false ? "missed" : "no data / in progress"}`}
      className={cn(
        "inline-flex h-6 w-6 items-center justify-center rounded-full",
        done === true && "bg-emerald-500 text-white",
        done === false && "bg-rose-500 text-white",
        done === null && "border border-dashed border-muted-foreground/40 text-muted-foreground",
      )}
    >
      {done === true ? <Check className="h-3.5 w-3.5" /> : done === false ? <X className="h-3.5 w-3.5" /> : <Minus className="h-3 w-3" />}
    </span>
  );
}

/** Overview card: each enabled habit's days, target and streak. */
export function HabitsCard({ habits }: { habits: HabitWeek[] }) {
  if (!habits.length) return null;
  return (
    <div className="inset-group">
      {habits.map((h) => (
        <div key={h.key} className="flex flex-wrap items-center gap-3 border-t border-border/60 px-4 py-3 first:border-t-0">
          <div className="min-w-[180px] flex-1">
            <p className="font-medium">{h.label}</p>
            <p className="text-xs text-muted-foreground">
              {h.hits}/7 days · target {h.target_days}
              {h.met === true ? " · met" : h.met === false ? " · missed" : ""}
              {h.no_data ? ` · ${h.no_data} no data` : ""}
            </p>
          </div>
          <div className="flex gap-1">
            {h.days.map((d) => (
              <DayMark key={d.date} {...d} />
            ))}
          </div>
          <span
            className={cn("inline-flex min-w-[64px] items-center justify-end gap-1 text-sm font-semibold", h.streak ? "text-orange-600" : "text-muted-foreground")}
            title="Days in a row, up to the latest day"
          >
            <Flame className="h-4 w-4" />
            {h.streak}
            {h.streak_open_ended ? "+" : ""}
          </span>
        </div>
      ))}
    </div>
  );
}
