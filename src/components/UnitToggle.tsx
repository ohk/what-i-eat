import { useEffect, useState } from "react";
import { GlassTabs } from "@/components/liquid-glass";
import {
  getUnitSystem,
  setUnitSystem,
  type UnitSystem,
} from "@/lib/units";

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
    <GlassTabs
      aria-label="Units"
      size="sm"
      value={system}
      onValueChange={select}
      className={className}
      options={[
        { value: "us", label: "US" },
        { value: "metric", label: "Metric" },
      ]}
    />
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
