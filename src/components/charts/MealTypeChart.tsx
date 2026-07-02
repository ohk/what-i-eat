import { Cell, Legend, Pie, PieChart, Tooltip } from "recharts";
import { AXIS_TICK, PIE_PALETTE, TOOLTIP_STYLE } from "./theme";
import { ChartCard } from "./ChartCard";

export function MealTypeChart({
  byType,
}: {
  byType: Record<string, number>;
}) {
  const data = Object.entries(byType)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  return (
    <ChartCard height={220} empty={data.length === 0} emptyLabel="No meals logged yet.">
      <PieChart>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius="55%"
          outerRadius="80%"
          paddingAngle={2}
          stroke="var(--color-card)"
          strokeWidth={2}
        >
          {data.map((entry, i) => (
            <Cell key={entry.name} fill={PIE_PALETTE[i % PIE_PALETTE.length]} />
          ))}
        </Pie>
        <Tooltip contentStyle={TOOLTIP_STYLE} />
        <Legend
          iconType="circle"
          wrapperStyle={{ fontSize: 12, textTransform: "capitalize" }}
          formatter={(value) => (
            <span style={{ color: AXIS_TICK.fill }}>{value}</span>
          )}
        />
      </PieChart>
    </ChartCard>
  );
}
