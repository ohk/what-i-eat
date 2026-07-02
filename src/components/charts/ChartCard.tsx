import type { ReactElement } from "react";
import { ResponsiveContainer } from "recharts";

export function ChartCard({
  height = 220,
  empty = false,
  emptyLabel = "Not enough data yet.",
  children,
}: {
  height?: number;
  empty?: boolean;
  emptyLabel?: string;
  children: ReactElement;
}) {
  if (empty) {
    return (
      <p className="px-4 py-8 text-center text-sm text-muted-foreground">
        {emptyLabel}
      </p>
    );
  }

  return (
    <div className="px-1 py-3 sm:px-2" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}
