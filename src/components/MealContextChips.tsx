import type { MealContextInput } from "@/lib/api";
import { cn } from "@/lib/utils";

const PLACES = [
  { value: "home", label: "Home" },
  { value: "restaurant", label: "Restaurant" },
  { value: "takeout", label: "Takeout" },
  { value: "work", label: "Work" },
  { value: "social", label: "Social" },
];

const PORTIONS = [25, 50, 75, 100];

/** Share of a family-style dish: label → % of the whole pot. */
const SHARES: { label: string; pct: number }[] = [
  { label: "½", pct: 50 },
  { label: "⅓", pct: 33.3 },
  { label: "¼", pct: 25 },
  { label: "⅕", pct: 20 },
  { label: "⅙", pct: 16.7 },
  { label: "⅛", pct: 12.5 },
];

function Chip({ active, onClick, children, label }: { active: boolean; onClick: () => void; children: React.ReactNode; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "h-8 min-w-8 rounded-full px-3 text-sm font-medium transition-colors",
        active ? "bg-primary text-primary-foreground" : "bg-muted text-foreground/80 hover:bg-muted/70",
      )}
    >
      {children}
    </button>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">
        {title}
        {hint && <span className="font-normal"> · {hint}</span>}
      </p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

/** Two-tap meal context: hunger, fullness, where, how much was eaten. Tap again to clear. */
export function MealContextChips({ value, onChange }: { value: MealContextInput; onChange: (v: MealContextInput) => void }) {
  const toggle = <K extends keyof MealContextInput>(key: K, v: MealContextInput[K]) =>
    onChange({ ...value, [key]: value[key] === v ? null : v });
  return (
    <div className="space-y-3">
      <Row title="Hunger before" hint="1 not hungry · 5 starving">
        {[1, 2, 3, 4, 5].map((n) => (
          <Chip key={n} active={value.hunger_before === n} onClick={() => toggle("hunger_before", n)} label={`Hunger ${n} of 5`}>
            {n}
          </Chip>
        ))}
      </Row>
      <Row title="Fullness after" hint="1 still hungry · 5 stuffed">
        {[1, 2, 3, 4, 5].map((n) => (
          <Chip key={n} active={value.fullness_after === n} onClick={() => toggle("fullness_after", n)} label={`Fullness ${n} of 5`}>
            {n}
          </Chip>
        ))}
      </Row>
      <Row title="Where">
        {PLACES.map((p) => (
          <Chip key={p.value} active={value.location === p.value} onClick={() => toggle("location", p.value)}>
            {p.label}
          </Chip>
        ))}
      </Row>
      <Row title="Shared dish?" hint="photo shows the whole pot or tray — pick your share">
        <Chip active={value.share_pct == null} onClick={() => onChange({ ...value, share_pct: null, servings_total: null })}>
          No
        </Chip>
        {SHARES.map((s) => (
          <Chip key={s.label} active={value.share_pct === s.pct} onClick={() => toggle("share_pct", s.pct)} label={`My share ${s.label}`}>
            {s.label}
          </Chip>
        ))}
      </Row>
      <Row title={value.share_pct != null ? "How much of your share did you eat?" : "How much did you eat?"}>
        {PORTIONS.map((p) => (
          <Chip key={p} active={value.portion_pct === p} onClick={() => toggle("portion_pct", p)}>
            {p === 100 ? "All" : `${p}%`}
          </Chip>
        ))}
      </Row>
    </div>
  );
}
