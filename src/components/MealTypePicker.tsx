import { useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PRESET_MEAL_TYPES } from "@/lib/meal-types";

interface MealTypePickerProps {
  value: string;
  onChange: (value: string) => void;
}

export function MealTypePicker({ value, onChange }: MealTypePickerProps) {
  const isPreset = (PRESET_MEAL_TYPES as readonly string[]).includes(value);
  const [customMode, setCustomMode] = useState(!isPreset && value !== "");

  function selectPreset(preset: string) {
    if (preset === "Custom") {
      setCustomMode(true);
      onChange("");
      return;
    }
    setCustomMode(false);
    onChange(preset);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {PRESET_MEAL_TYPES.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => selectPreset(preset)}
            className={cn(
              "rounded-full px-4 py-2 text-sm font-medium transition-colors",
              !customMode && value === preset
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-foreground hover:bg-muted/80",
            )}
          >
            {preset}
          </button>
        ))}
        <button
          type="button"
          onClick={() => selectPreset("Custom")}
          className={cn(
            "rounded-full px-4 py-2 text-sm font-medium transition-colors",
            customMode
              ? "bg-primary text-primary-foreground"
              : "bg-muted text-foreground hover:bg-muted/80",
          )}
        >
          Custom
        </button>
      </div>
      {customMode && (
        <Input
          placeholder="e.g. Late-night snack"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="rounded-xl border-0 bg-muted"
        />
      )}
    </div>
  );
}
