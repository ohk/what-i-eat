import { MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { browserTimeZone, getLocation, getRole, setLocation, type LocationInfo } from "@/lib/api";

const DISMISS_KEY = "location-prompt-dismissed";
let cached: LocationInfo | null = null;

function cityOf(tz: string): string {
  return tz.split("/").pop()?.replace(/_/g, " ") ?? tz;
}

/**
 * Owner only: asks where they are when no location is set, or when this
 * device's zone differs from the saved location (they probably travelled).
 */
export function LocationPrompt() {
  const role = getRole();
  const device = browserTimeZone();
  const [info, setInfo] = useState<LocationInfo | null>(cached);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === device);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (role !== "owner" || cached) return;
    getLocation()
      .then((r) => {
        cached = r;
        setInfo(r);
      })
      .catch(() => {});
  }, [role]);

  if (role !== "owner" || !info || !device || dismissed) return null;
  const current = info.current;
  if (current && current.tz === device) return null;

  async function confirm() {
    if (!device) return;
    setBusy(true);
    try {
      await setLocation(device, cityOf(device));
      cached = await getLocation();
      setInfo(cached);
    } finally {
      setBusy(false);
    }
  }

  function dismiss() {
    if (device) localStorage.setItem(DISMISS_KEY, device);
    setDismissed(true);
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-sky-500/10 px-4 py-3 text-sm text-sky-950">
      <MapPin className="h-4 w-4 shrink-0 text-sky-700" />
      <p className="min-w-0 flex-1">
        {current ? (
          <>
            This device is on <b>{cityOf(device)}</b> time but your location is <b>{current.city ?? cityOf(current.tz)}</b>.
            Moved? New meals, days and the late-meal rule follow your location.
          </>
        ) : (
          <>
            No location set — days and meal times are using <b>{info.tz}</b>. Set where you are so they follow your local clock.
          </>
        )}
      </p>
      <div className="flex gap-2">
        <Button size="sm" className="rounded-full" disabled={busy} onClick={confirm}>
          I'm in {cityOf(device)}
        </Button>
        <Button size="sm" variant="ghost" className="rounded-full" onClick={dismiss}>
          Not now
        </Button>
      </div>
    </div>
  );
}
