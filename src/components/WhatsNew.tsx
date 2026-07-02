import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  APP_VERSION,
  CHANGELOG,
  type ChangelogEntry,
  getEntriesSince,
} from "@/lib/changelog";

const STORAGE_KEY = "whatsnew:lastSeenVersion";

function EntryList({ entries }: { entries: ChangelogEntry[] }) {
  return (
    <ul className="space-y-4">
      {entries.map((entry) => (
        <li key={entry.version} className="space-y-1.5">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold">v{entry.version}</span>
            <span className="text-xs text-muted-foreground">{entry.date}</span>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {entry.changes.map((change, i) => (
              <li key={i}>{change}</li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function WhatsNew() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ChangelogEntry[]>([]);
  const [showFullHistory, setShowFullHistory] = useState(false);

  useEffect(() => {
    let lastSeen: string | null = null;
    try {
      lastSeen = localStorage.getItem(STORAGE_KEY);
    } catch {
      return;
    }

    if (!lastSeen) {
      // First-ever run: set the baseline silently, don't show the popup.
      try {
        localStorage.setItem(STORAGE_KEY, APP_VERSION);
      } catch {
        // Ignore storage errors.
      }
      return;
    }

    if (lastSeen !== APP_VERSION) {
      setEntries(getEntriesSince(lastSeen));
      setOpen(true);
    }
  }, []);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setShowFullHistory(false);
      try {
        localStorage.setItem(STORAGE_KEY, APP_VERSION);
      } catch {
        // Ignore storage errors.
      }
    }
  }

  const visibleEntries = showFullHistory ? CHANGELOG : entries;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[85vh] gap-0 overflow-hidden p-0">
        <DialogHeader className="space-y-1.5 p-6 pb-4">
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {showFullHistory ? "Changelog" : "What's new"}
          </DialogTitle>
          <DialogDescription>
            {showFullHistory
              ? "Every version and what changed."
              : "Here's what changed in the latest update."}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[45vh] overflow-y-auto px-6">
          <EntryList entries={visibleEntries} />
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 border-t p-6 pt-4 sm:justify-between">
          <div className="flex items-center gap-3">
            {!showFullHistory && (
              <button
                type="button"
                onClick={() => setShowFullHistory(true)}
                className="text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                View full history
              </button>
            )}
            <span className="text-xs text-muted-foreground">v{APP_VERSION}</span>
          </div>
          <Button onClick={() => handleOpenChange(false)}>Got it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
