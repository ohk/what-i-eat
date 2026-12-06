import { formatDistanceToNow, parseISO } from "date-fns";
import { Bell, ClipboardList, Flame, MessageCircle, NotebookPen, Pill, Scale, Target, UtensilsCrossed, Weight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { getInbox, getRole, markInboxRead, type InboxItem } from "@/lib/api";
import { cn } from "@/lib/utils";

const ICON: Record<InboxItem["type"], typeof Bell> = {
  comment: MessageCircle,
  weekly_note: NotebookPen,
  reflection: ClipboardList,
  nutrition_correction: UtensilsCrossed,
  goal_change: Target,
  plan_change: ClipboardList,
  habits_change: Flame,
  portion: Weight,
  medication: Pill,
  visit: Scale,
};

/** Bell with the unread count of what the other side wrote; opens the list. */
export function InboxButton() {
  const role = getRole();
  const navigate = useNavigate();
  const [items, setItems] = useState<InboxItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    getInbox()
      .then((r) => {
        setItems(r.items);
        setUnread(r.unread);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);

  useEffect(() => {
    if (!role) return;
    refresh();
    const id = window.setInterval(refresh, 120_000);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [role, refresh]);

  if (!role) return null;

  function show() {
    setOpen(true);
    refresh();
    // Opening marks everything read; items keep their "new" dot until closed.
    if (unread) markInboxRead().then(() => setUnread(0)).catch(() => {});
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative h-9 w-9 rounded-full"
        onClick={show}
        aria-label={unread ? `Inbox, ${unread} new` : "Inbox"}
      >
        <Bell className="h-[1.125rem] w-[1.125rem]" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[0.625rem] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setItems((list) => list.map((i) => ({ ...i, unread: false })));
        }}
      >
        <DialogContent className="max-h-[85dvh] max-w-lg overflow-y-auto">
          <DialogTitle>{role === "owner" ? "From your dietitian" : "From your client"}</DialogTitle>
          <p className="-mt-2 text-xs text-muted-foreground">Last 30 days: comments, notes, corrections, goal changes and visits.</p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {!items.length && !error && <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet.</p>}
          <ul className="-mx-2 space-y-0.5">
            {items.map((item) => {
              const Icon = ICON[item.type] ?? Bell;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className="flex w-full gap-3 rounded-xl px-2 py-2 text-left hover:bg-muted/60"
                    onClick={() => {
                      setOpen(false);
                      navigate(item.url);
                    }}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                        item.unread ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-sm leading-snug", item.unread && "font-semibold")}>{item.title}</span>
                      {item.body && <span className="line-clamp-2 block text-xs text-muted-foreground">{item.body}</span>}
                      <span className="block text-[0.6875rem] text-muted-foreground/80">
                        {formatDistanceToNow(parseISO(item.at), { addSuffix: true })}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
