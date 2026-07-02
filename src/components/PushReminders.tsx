import { Bell, BellOff } from "lucide-react";
import { useEffect, useState } from "react";
import { InsetSection } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import {
  pushPublicKey,
  subscribePush,
  unsubscribePush,
  type Role,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const REMINDER_HOURS = [
  { hour: 8, label: "8:00 AM" },
  { hour: 12, label: "12:00 PM" },
  { hour: 15, label: "3:00 PM" },
  { hour: 18, label: "6:00 PM" },
  { hour: 21, label: "9:00 PM" },
];

function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

/** Convert a local hour to the UTC "HH:00" string the server matches on. */
function localHourToUtc(hour: number): string {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return `${String(d.getUTCHours()).padStart(2, "0")}:00`;
}

export function PushReminders({ role }: { role: Role | null }) {
  const [supported] = useState(pushSupported());
  const [enabled, setEnabled] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [selected, setSelected] = useState<number[]>([8, 12, 18]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!supported) return;
    pushPublicKey()
      .then((r) => {
        setEnabled(r.enabled);
        setPublicKey(r.publicKey);
      })
      .catch(() => setEnabled(false));

    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setSubscribed(Boolean(sub)))
      .catch(() => setSubscribed(false));
  }, [supported]);

  function toggleHour(hour: number) {
    setSelected((prev) =>
      prev.includes(hour) ? prev.filter((h) => h !== hour) : [...prev, hour],
    );
  }

  async function enablePush() {
    if (!publicKey) return;
    setBusy(true);
    setStatus(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus("Notifications permission was denied.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
      const times = selected.map(localHourToUtc);
      await subscribePush(sub.toJSON() as PushSubscriptionJSON, times);
      setSubscribed(true);
      setStatus("Reminders enabled.");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not enable reminders.");
    } finally {
      setBusy(false);
    }
  }

  async function updateTimes() {
    if (!publicKey) return;
    setBusy(true);
    setStatus(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) {
        await enablePush();
        return;
      }
      const times = selected.map(localHourToUtc);
      await subscribePush(sub.toJSON() as PushSubscriptionJSON, times);
      setStatus("Reminder times updated.");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not update reminders.");
    } finally {
      setBusy(false);
    }
  }

  async function disablePush() {
    setBusy(true);
    setStatus(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribePush(sub.endpoint);
        await sub.unsubscribe();
      }
      setSubscribed(false);
      setStatus("Reminders disabled.");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not disable reminders.");
    } finally {
      setBusy(false);
    }
  }

  if (!supported) return null;

  return (
    <InsetSection label="Meal reminders">
      <div className="space-y-3 p-4">
        {!enabled ? (
          <p className="text-sm text-muted-foreground">
            Push reminders aren't configured yet. The app owner needs to set the
            VAPID keys as Worker secrets.
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Get a nudge to log your meals. Pick the times that work for you.
            </p>
            <div className="flex flex-wrap gap-2">
              {REMINDER_HOURS.map(({ hour, label }) => (
                <button
                  key={hour}
                  type="button"
                  onClick={() => toggleHour(hour)}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                    selected.includes(hour)
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground hover:bg-muted/80",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {!subscribed ? (
                <Button
                  size="sm"
                  className="gap-1.5 rounded-full"
                  disabled={busy || selected.length === 0}
                  onClick={enablePush}
                >
                  <Bell className="h-4 w-4" />
                  {busy ? "…" : "Enable reminders"}
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="gap-1.5 rounded-full"
                    disabled={busy}
                    onClick={updateTimes}
                  >
                    <Bell className="h-4 w-4" />
                    {busy ? "…" : "Update times"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1.5 rounded-full text-muted-foreground"
                    disabled={busy}
                    onClick={disablePush}
                  >
                    <BellOff className="h-4 w-4" />
                    Disable
                  </Button>
                </>
              )}
            </div>
            {role !== "owner" && (
              <p className="text-xs text-muted-foreground">
                Tip: reminders are most useful for the meal logger.
              </p>
            )}
          </>
        )}
        {status && <p className="text-xs text-muted-foreground">{status}</p>}
      </div>
    </InsetSection>
  );
}
