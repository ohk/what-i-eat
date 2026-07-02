import { Droplet, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { addWater, getWaterDayTotal, type Role } from "@/lib/api";

function formatMl(ml: number): string {
  if (ml >= 1000) return `${(ml / 1000).toFixed(ml % 1000 === 0 ? 0 : 1)} L`;
  return `${ml} ml`;
}

export function WaterDayTotal({ day, role }: { day: string; role: Role }) {
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getWaterDayTotal(day)
      .then((r) => {
        if (active) setTotal(r.total_ml);
      })
      .catch(() => {
        if (active) setTotal(0);
      });
    return () => {
      active = false;
    };
  }, [day]);

  async function add(amount: number) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await addWater(amount, `${day}T12:00:00.000Z`);
      setTotal(r.total_ml);
    } catch {
      // ignore; total stays as-is
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <span className="flex items-center gap-1 text-xs font-medium text-sky-600">
        <Droplet className="h-3.5 w-3.5" />
        {total == null ? "—" : formatMl(total)}
      </span>
      {role === "owner" && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => add(250)}
            className="flex items-center rounded-full bg-sky-500/10 px-2 py-0.5 text-xs font-medium text-sky-600 transition-colors hover:bg-sky-500/20 disabled:opacity-50"
          >
            <Plus className="h-3 w-3" />
            250
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => add(500)}
            className="flex items-center rounded-full bg-sky-500/10 px-2 py-0.5 text-xs font-medium text-sky-600 transition-colors hover:bg-sky-500/20 disabled:opacity-50"
          >
            <Plus className="h-3 w-3" />
            500
          </button>
        </div>
      )}
    </div>
  );
}
