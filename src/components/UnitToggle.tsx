import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  getUnitSystem,
  setUnitSystem,
  type UnitSystem,
} from "@/lib/units";
import { cn } from "@/lib/utils";

export function UnitToggle({ className }: { className?: string }) {
  const [system, setSystem] = useState<UnitSystem>(() => getUnitSystem());

  useEffect(() => {
    function onChange(event: Event) {
      const next = (event as CustomEvent<UnitSystem>).detail;
      setSystem(next);
    }
    window.addEventListener("unit-system-change", onChange);
    return () => window.removeEventListener("unit-system-change", onChange);
  }, []);

  function select(next: UnitSystem) {
    setUnitSystem(next);
    setSystem(next);
  }

  return (
    <div
      className={cn(
        "inline-flex rounded-full bg-muted p-0.5 text-xs font-medium",
        className,
      )}
    >
      <Button
        type="button"
        size="sm"
        variant={system === "us" ? "default" : "ghost"}
        className="h-7 rounded-full px-3"
        onClick={() => select("us")}
      >
        US
      </Button>
      <Button
        type="button"
        size="sm"
        variant={system === "metric" ? "default" : "ghost"}
        className="h-7 rounded-full px-3"
        onClick={() => select("metric")}
      >
        Metric
      </Button>
    </div>
  );
}

export function useUnitSystem(): UnitSystem {
  const [system, setSystem] = useState<UnitSystem>(() => getUnitSystem());

  useEffect(() => {
    function onChange(event: Event) {
      setSystem((event as CustomEvent<UnitSystem>).detail);
    }
    window.addEventListener("unit-system-change", onChange);
    return () => window.removeEventListener("unit-system-change", onChange);
  }, []);

  return system;
}
