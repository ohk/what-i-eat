import { formatDistanceToNow, parseISO } from "date-fns";
import { Copy, Download, Plus, Send, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { InsetSection } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createBackup,
  createWebhook,
  deleteWebhook,
  downloadBackup,
  getBackups,
  getNudges,
  getWebhooks,
  saveNudges,
  testWebhook,
  updateWebhook,
  type BackupInfo,
  type NudgeRule,
  type Webhook,
} from "@/lib/api";

const NUDGE_TEXT: Record<NudgeRule["kind"], string> = {
  no_meal_by: "No meal logged by",
  water_below_by: "Water under the amount by",
  no_weigh_in: "No weigh-in for N days, checked at",
  no_checkin_by: "No check-in by",
};

/** Server-side nudges: push to the owner + an event for the agent (owner or dietitian). */
export function NudgeRules() {
  const [rules, setRules] = useState<NudgeRule[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    getNudges().then(setRules).catch((e) => setMsg(e.message));
  }, []);
  if (!rules) return msg ? <p className="mb-5 text-sm text-destructive">{msg}</p> : null;
  const set = (kind: NudgeRule["kind"], patch: Partial<NudgeRule>) => {
    setRules(rules.map((r) => (r.kind === kind ? { ...r, ...patch } : r)));
    setDirty(true);
  };
  return (
    <InsetSection label="Nudges">
      <p className="px-4 pt-3 text-xs text-muted-foreground">
        Checked every hour in the client's time zone. When one fires, the client's devices get a push and the agent gets a
        nudge.fired event, so the reminder and the coach's message arrive together.
      </p>
      {rules.map((r) => (
        <div key={r.kind} className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3 text-sm last:border-b-0">
          <label className="flex min-w-[220px] flex-1 items-center gap-2">
            <input type="checkbox" checked={r.enabled} onChange={(e) => set(r.kind, { enabled: e.target.checked })} className="h-4 w-4 accent-primary" />
            {NUDGE_TEXT[r.kind]}
          </label>
          {r.ml !== undefined && (
            <label className="flex items-center gap-1">
              <Input type="number" step={250} value={r.ml} onChange={(e) => set(r.kind, { ml: Number(e.target.value) })} className="h-8 w-20" /> ml
            </label>
          )}
          {r.days !== undefined && (
            <label className="flex items-center gap-1">
              <Input type="number" value={r.days} onChange={(e) => set(r.kind, { days: Number(e.target.value) })} className="h-8 w-16" /> days
            </label>
          )}
          <Input type="time" value={r.time} onChange={(e) => set(r.kind, { time: e.target.value })} className="h-8 w-28" />
        </div>
      ))}
      {(dirty || msg) && (
        <div className="flex items-center gap-3 px-4 py-3">
          {dirty && (
            <Button
              size="sm"
              className="rounded-full"
              onClick={() =>
                saveNudges(rules)
                  .then((r) => {
                    setRules(r);
                    setDirty(false);
                    setMsg("Saved");
                  })
                  .catch((e) => setMsg(e.message))
              }
            >
              Save nudges
            </Button>
          )}
          {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        </div>
      )}
    </InsetSection>
  );
}

/** Event webhooks for agents (owner or dietitian). */
export function Webhooks() {
  const [hooks, setHooks] = useState<Webhook[] | null>(null);
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => getWebhooks().then(setHooks).catch((e) => setMsg(e.message));
  useEffect(() => {
    load();
  }, []);
  if (!hooks) return msg ? <p className="mb-5 text-sm text-destructive">{msg}</p> : null;
  const act = (fn: () => Promise<unknown>, ok?: string) =>
    fn()
      .then(() => {
        if (ok) setMsg(ok);
        return load();
      })
      .catch((e) => setMsg(e instanceof Error ? e.message : "Failed"));
  return (
    <InsetSection label="Webhooks (for agents)">
      <p className="px-4 pt-3 text-xs text-muted-foreground">
        Every event (meal analyzed, comment, nudge, …) is POSTed to the URL within seconds, signed with the secret. See
        /llms/agent.md for the format.
      </p>
      {hooks.map((h) => (
        <div key={h.id} className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3 text-sm">
          <div className="min-w-[220px] flex-1">
            <p className="truncate font-medium">{h.url}</p>
            <p className="text-xs text-muted-foreground">
              {h.active ? "active" : "paused"} · {h.events ? h.events.join(", ") : "all events"}
              {h.last_success_at && ` · last delivered ${formatDistanceToNow(parseISO(h.last_success_at), { addSuffix: true })}`}
              {h.failures > 0 && ` · ${h.failures} failures (${h.last_error})`}
            </p>
          </div>
          <Button size="sm" variant="ghost" className="h-8 gap-1 rounded-full" onClick={() => act(async () => { const r = await testWebhook(h.id); setMsg(r.ok ? `Test delivered (HTTP ${r.status})` : `Test failed: ${r.error}`); })}>
            <Send className="h-3.5 w-3.5" /> Test
          </Button>
          <Button size="sm" variant="ghost" className="h-8 rounded-full" onClick={() => act(() => updateWebhook(h.id, { active: !h.active }))}>
            {h.active ? "Pause" : "Resume"}
          </Button>
          <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full" aria-label="Delete webhook" onClick={() => act(() => deleteWebhook(h.id))}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Input placeholder="https://your-agent.example/hooks/what-i-ate" value={url} onChange={(e) => setUrl(e.target.value)} className="h-9 min-w-[260px] flex-1" />
        <Button
          size="sm"
          variant="secondary"
          className="gap-1 rounded-full"
          disabled={!url.trim()}
          onClick={() =>
            act(async () => {
              const w = await createWebhook({ url: url.trim() });
              setSecret(w.secret);
              setUrl("");
            })
          }
        >
          <Plus className="h-3.5 w-3.5" /> Add
        </Button>
      </div>
      {secret && (
        <div className="mx-4 mb-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
          Signing secret (shown once; give it to the agent to verify X-WIE-Signature):
          <div className="mt-1 flex items-center gap-2">
            <code className="break-all rounded bg-white px-2 py-1">{secret}</code>
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Copy secret" onClick={() => navigator.clipboard?.writeText(secret)}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
      {msg && <p className="px-4 pb-3 text-xs text-muted-foreground">{msg}</p>}
    </InsetSection>
  );
}

/** Daily automatic backups kept on the server (owner). */
export function Backups() {
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => getBackups().then(setList).catch((e) => setMsg(e.message));
  useEffect(() => {
    load();
  }, []);
  return (
    <InsetSection label="Automatic backups">
      <p className="px-4 pt-3 text-xs text-muted-foreground">
        A full JSON backup (gzip) is made every night at 03:00; the last 14 days and one per month for a year are kept.
        Download one now and then to keep a copy off the server. Photos stay in storage and are not in the file.
      </p>
      <div className="divide-y divide-border/60">
        {(list ?? []).slice(0, 8).map((b) => (
          <div key={b.name} className="flex items-center gap-2 px-4 py-2 text-sm">
            <span className="flex-1">
              {b.date} <span className="text-xs text-muted-foreground">· {(b.bytes / 1024).toFixed(0)} KB</span>
            </span>
            <Button size="sm" variant="ghost" className="h-8 gap-1 rounded-full" onClick={() => downloadBackup(b.name).catch((e) => setMsg(e.message))}>
              <Download className="h-3.5 w-3.5" /> Download
            </Button>
          </div>
        ))}
        {list && list.length === 0 && <p className="px-4 py-2 text-sm text-muted-foreground">No backups yet; the first runs tonight.</p>}
      </div>
      <div className="flex items-center gap-3 px-4 py-3">
        <Button
          size="sm"
          variant="secondary"
          className="rounded-full"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            createBackup()
              .then(() => load())
              .catch((e) => setMsg(e.message))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? "Backing up…" : "Back up now"}
        </Button>
        {msg && <span className="text-xs text-destructive">{msg}</span>}
      </div>
    </InsetSection>
  );
}
