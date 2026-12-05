import { formatDistanceToNow, parseISO } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { getGoalHistory, getGoals, getRole, saveGoals, type Goal, type GoalChange, type GoalKey } from "@/lib/api";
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
  const [reason, setReason] = useState("");
  const [history, setHistory] = useState<GoalChange[]>([]);
  const me = getRole();

  function load(list: Goal[]) {
    setGoals(list);
    setDrafts(Object.fromEntries(list.map((g) => [g.key, { enabled: g.enabled, text: toText(g, g.target) }])));
  }

  useEffect(() => {
    getGoals().then(load).catch((e) => setError(e.message));
    getGoalHistory().then(setHistory).catch(() => {});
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
      load(await saveGoals(changes.map(({ key, enabled, target }) => ({ key, enabled, target })), reason));
      setReason("");
      setSavedAt(Date.now());
      getGoalHistory().then(setHistory).catch(() => {});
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
      {changes.length > 0 && (
        <Input
          placeholder="Why the change? (shown to the client, e.g. “muscle dropped on the last two scans”)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="max-w-2xl"
          aria-label="Reason for the change"
        />
      )}
      <div className="flex items-center gap-3">
        <Button className="rounded-full" disabled={!changes.length || invalid || saving} onClick={save}>
          {saving ? "Saving…" : changes.length ? `Save ${changes.length} change${changes.length === 1 ? "" : "s"}` : "Saved"}
        </Button>
        {invalid && <p className="text-xs text-destructive">A target is out of range.</p>}
        {error && <p className="text-xs text-destructive">{error}</p>}
        {savedAt && !changes.length && <p className="text-xs text-muted-foreground">Goals updated.</p>}
      </div>

      {history.length > 0 && (
        <section>
          <p className="section-label">Change history</p>
          <ul className="inset-group">
            {history.map((h) => (
              <li key={h.id} className="border-t border-border/60 px-4 py-2.5 text-sm first:border-t-0">
                <p>
                  <span className="font-medium">{h.label}</span>{" "}
                  {h.old_target !== h.new_target && (
                    <span className="tabular-nums">
                      {h.old_display ?? "—"} → <b>{h.new_display}</b>
                    </span>
                  )}
                  {h.old_enabled !== h.new_enabled && (
                    <span className="text-muted-foreground"> {h.new_enabled ? "· turned on" : "· turned off"}</span>
                  )}
                </p>
                {h.reason && <p className="text-xs text-foreground/80">“{h.reason}”</p>}
                <p className="text-[0.6875rem] text-muted-foreground">
                  {h.changed_by === me ? "You" : h.changed_by === "dietitian" ? "Dietitian" : "Client"} ·{" "}
                  {formatDistanceToNow(parseISO(h.changed_at), { addSuffix: true })}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
