import { format, formatDistanceToNow, parseISO } from "date-fns";
import { Check, FilePen, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { confirmDraft, discardDraft, fetchImageUrl, getDrafts, type MealDraft } from "@/lib/api";

function Thumb({ url }: { url: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    fetchImageUrl(url)
      .then((x) => setSrc((u = x)))
      .catch(() => setSrc(null));
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [url]);
  return src ? <img src={src} alt="" className="h-14 w-14 rounded-lg object-cover" /> : <div className="h-14 w-14 rounded-lg bg-muted" />;
}

/**
 * Meals the agent started but hasn't confirmed (it may be waiting on one
 * question). They aren't counted or shown to the dietitian until confirmed;
 * unconfirmed drafts disappear after 24 h.
 */
export function DraftMeals({ onConfirmed }: { onConfirmed: () => void }) {
  const [drafts, setDrafts] = useState<MealDraft[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => getDrafts().then(setDrafts).catch(() => setDrafts([]));
  useEffect(() => {
    load();
  }, []);
  if (!drafts.length) return null;
  const act = async (id: string, fn: () => Promise<unknown>, confirmed = false) => {
    setBusy(id);
    try {
      await fn();
      await load();
      if (confirmed) onConfirmed();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="mb-5">
      <p className="section-label">Drafts from your agent ({drafts.length})</p>
      <div className="inset-group">
        {drafts.map((d) => (
          <div key={d.id} className="flex items-center gap-3 border-t border-border/60 px-4 py-3 first:border-t-0">
            {d.photos[0] ? <Thumb url={d.photos[0].url} /> : <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-muted"><FilePen className="h-5 w-5 text-muted-foreground" /></div>}
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">
                {d.meal.meal_type} · {format(parseISO(d.meal.eaten_at), "EEE HH:mm")}
              </p>
              {d.meal.user_notes && <p className="truncate text-muted-foreground">{d.meal.user_notes}</p>}
              {d.question && <p className="text-xs text-primary">Waiting on: {d.question}</p>}
              <p className="text-xs text-muted-foreground">expires {formatDistanceToNow(parseISO(d.expires_at), { addSuffix: true })}</p>
            </div>
            <Button size="sm" className="h-8 gap-1 rounded-full" disabled={busy === d.id} onClick={() => act(d.id, () => confirmDraft(d.id), true)}>
              <Check className="h-3.5 w-3.5" /> Log it
            </Button>
            <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full" aria-label="Discard draft" disabled={busy === d.id} onClick={() => act(d.id, () => discardDraft(d.id))}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}
