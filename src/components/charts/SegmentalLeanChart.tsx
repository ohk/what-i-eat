import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { kgToLb, massUnitLabel, type UnitSystem } from "@/lib/units";
import { AXIS_TICK, CHART_COLORS, TOOLTIP_STYLE } from "./theme";
import { ChartCard } from "./ChartCard";

export interface SegmentalLean {
  rightArm: number | null;
  leftArm: number | null;
  trunk: number | null;
  rightLeg: number | null;
  leftLeg: number | null;
}

const SEGMENTS: { key: keyof SegmentalLean; label: string }[] = [
  { key: "rightArm", label: "R arm" },
  { key: "leftArm", label: "L arm" },
  { key: "trunk", label: "Trunk" },
  { key: "rightLeg", label: "R leg" },
  { key: "leftLeg", label: "L leg" },
];

export function SegmentalLeanChart({
  values,
  unitSystem,
}: {
  values: SegmentalLean;
  unitSystem: UnitSystem;
}) {
  const unit = massUnitLabel(unitSystem);
  const toDisplay = (kg: number | null) =>
    kg == null ? null : Math.round((unitSystem === "us" ? kgToLb(kg) : kg) * 10) / 10;

  const data = SEGMENTS.map((s) => ({
    label: s.label,
    value: toDisplay(values[s.key]),
    isTrunk: s.key === "trunk",
  }));

  const hasData = data.some((d) => d.value != null && d.value > 0);

  return (
    <ChartCard
      height={200}
      empty={!hasData}
      emptyLabel="No segmental lean data for this scan."
    >
      <BarChart
        layout="vertical"
        data={data}
        margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} horizontal={false} />
        <XAxis
          type="number"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          unit={` ${unit}`}
        />
        <YAxis
          type="category"
          dataKey="label"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={44}
        />
        <Tooltip
          cursor={{ fill: "var(--color-muted)", opacity: 0.4 }}
          contentStyle={TOOLTIP_STYLE}
          formatter={(value) => [value == null ? "—" : `${value} ${unit}`, "Lean"]}
        />
        <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={22}>
          {data.map((entry) => (
            <Cell
              key={entry.label}
              fill={entry.isTrunk ? CHART_COLORS.primary : CHART_COLORS.veggie}
            />
          ))}
        </Bar>
      </BarChart>
    </ChartCard>
  );
}
