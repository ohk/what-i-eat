import { formatDistanceToNow, parseISO } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { getGoals, saveGoals, type Goal, type GoalKey } from "@/lib/api";
import { cn } from "@/lib/utils";
import { hhmm } from "./format";

interface Draft {
  enabled: boolean;
  /** Text as typed; time goals use HH:MM. */
  text: string;
}

function toText(goal: Goal, target: number): string {
  return goal.format === "time" ? hhmm(target) : String(target);
}

function parse(goal: Goal, text: string): number | null {
  if (goal.format === "time") {
    const m = text.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const v = Number(m[1]) * 60 + Number(m[2]);
    return v >= goal.min && v <= goal.max ? v : null;
  }
  const v = Number(text);
  return text.trim() && Number.isFinite(v) && v >= goal.min && v <= goal.max ? v : null;
}

export function GoalsEditor({ onSaved }: { onSaved: () => void }) {
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  function load(list: Goal[]) {
    setGoals(list);
    setDrafts(Object.fromEntries(list.map((g) => [g.key, { enabled: g.enabled, text: toText(g, g.target) }])));
  }

  useEffect(() => {
    getGoals().then(load).catch((e) => setError(e.message));
  }, []);

  const changes = useMemo(() => {
    if (!goals) return [];
    return goals
      .map((g) => {
        const d = drafts[g.key];
        if (!d) return null;
        const target = parse(g, d.text);
        if (d.enabled === g.enabled && target === g.target) return null;
        return { key: g.key as GoalKey, enabled: d.enabled, target: target ?? undefined, invalid: target == null };
      })
      .filter((c): c is NonNullable<typeof c> => c != null);
  }, [goals, drafts]);
  const invalid = changes.some((c) => c.invalid);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      load(await saveGoals(changes.map(({ key, enabled, target }) => ({ key, enabled, target }))));
      setSavedAt(Date.now());
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save goals");
    } finally {
      setSaving(false);
    }
  }

  if (!goals) {
    return error ? <p className="text-sm text-destructive">{error}</p> : <Skeleton className="h-96 rounded-xl" />;
  }

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-muted-foreground">
        Targets drive the scorecard, the ✓/✗ marks in the food diary and the flags in “Needs
        attention”. The client's agent reads them too, so it can coach toward them during the day.
      </p>
      <div className="inset-group">
        {goals.map((g) => {
          const d = drafts[g.key];
          const bad = d && parse(g, d.text) == null;
          return (
            <div key={g.key} className="flex flex-wrap items-center gap-3 border-t border-border/60 px-4 py-3 first:border-t-0">
              <label className="flex min-w-[220px] flex-1 cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
                  checked={d?.enabled ?? false}
                  onChange={(e) => setDrafts((p) => ({ ...p, [g.key]: { ...p[g.key], enabled: e.target.checked } }))}
                />
                <span>
                  <span className="block text-sm font-medium">{g.label}</span>
                  <span className="block text-xs text-muted-foreground">{g.description}</span>
                </span>
              </label>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">
                  {g.format === "time" ? "by" : g.direction === "min" ? "at least" : "at most"}
                </span>
                <Input
                  type={g.format === "time" ? "time" : "number"}
                  inputMode="decimal"
                  value={d?.text ?? ""}
                  disabled={!d?.enabled}
                  onChange={(e) => setDrafts((p) => ({ ...p, [g.key]: { ...p[g.key], text: e.target.value } }))}
                  className={cn("h-9 w-28 tabular-nums", bad && d?.enabled && "border-destructive")}
                  aria-label={`${g.label} target`}
                />
                <span className="w-12 text-sm text-muted-foreground">{g.format === "time" ? "" : g.unit}</span>
              </div>
              {g.updated_at && (
                <p className="w-full pl-7 text-[0.6875rem] text-muted-foreground">
                  Set by {g.updated_by} {formatDistanceToNow(parseISO(g.updated_at), { addSuffix: true })}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <Button className="rounded-full" disabled={!changes.length || invalid || saving} onClick={save}>
          {saving ? "Saving…" : changes.length ? `Save ${changes.length} change${changes.length === 1 ? "" : "s"}` : "Saved"}
        </Button>
        {invalid && <p className="text-xs text-destructive">A target is out of range.</p>}
        {error && <p className="text-xs text-destructive">{error}</p>}
        {savedAt && !changes.length && <p className="text-xs text-muted-foreground">Goals updated.</p>}
      </div>
    </div>
  );
}
