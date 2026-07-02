import { format, parseISO } from "date-fns";
import { MessageCircle, Send, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  addComment,
  deleteComment,
  getRole,
  listComments,
  type MealComment,
  type Role,
} from "@/lib/api";
import { cn } from "@/lib/utils";

export function MealComments({
  mealId,
  role,
}: {
  mealId: string;
  role: Role;
}) {
  const currentRole = getRole();
  const [comments, setComments] = useState<MealComment[]>([]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    listComments(mealId)
      .then((data) => {
        if (active) {
          setComments(data);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [mealId]);

  async function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const created = await addComment(mealId, text);
      setComments((prev) => [...prev, created]);
      setDraft("");
    } catch {
      // ignore
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await deleteComment(id);
      setComments((prev) => prev.filter((c) => c.id !== id));
    } catch {
      // ignore
    }
  }

  const count = comments.length;
  if (!loaded && count === 0) return null;

  return (
    <div className="mt-3 border-t border-border/60 pt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <MessageCircle className="h-3.5 w-3.5" />
        {count > 0 ? `${count} comment${count === 1 ? "" : "s"}` : "Add comment"}
      </button>

      {(open || count > 0) && (
        <div className="mt-2 space-y-2">
          {comments.map((comment) => {
            const mine = comment.author_role === currentRole;
            const isOwner = comment.author_role === "owner";
            return (
              <div
                key={comment.id}
                className={cn(
                  "group flex flex-col rounded-xl px-3 py-2 text-sm",
                  isOwner
                    ? "bg-primary/10 text-foreground"
                    : "bg-emerald-500/10 text-foreground",
                )}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2">
                  <span className="text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
                    {comment.author_role}
                    {" · "}
                    {format(parseISO(comment.created_at), "MMM d, h:mm a")}
                  </span>
                  {mine && (
                    <button
                      type="button"
                      onClick={() => remove(comment.id)}
                      className="text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                      aria-label="Delete comment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-wrap leading-relaxed">
                  {comment.body}
                </p>
              </div>
            );
          })}

          {open && (
            <div className="flex items-end gap-2">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`Comment as ${role}`}
                rows={1}
                className="min-h-[38px] flex-1 resize-none rounded-xl border-0 bg-muted px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
                }}
              />
              <button
                type="button"
                disabled={busy || !draft.trim()}
                onClick={submit}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                aria-label="Send comment"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
