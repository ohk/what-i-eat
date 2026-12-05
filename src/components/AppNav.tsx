import {
  Activity,
  CalendarRange,
  LineChart,
  Settings,
  UtensilsCrossed,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { GlassLens } from "@/components/liquid-glass";
import { getRole } from "@/lib/api";
import { cn } from "@/lib/utils";

const reviewTab = { to: "/review", label: "Review", icon: CalendarRange };

const ownerTabs = [
  { to: "/meals", label: "Meals", icon: UtensilsCrossed },
  { to: "/inbody", label: "InBody", icon: Activity },
  { to: "/progress", label: "Progress", icon: LineChart },
  reviewTab,
  { to: "/settings", label: "Settings", icon: Settings },
];

// The dietitian's main job is the weekly review, so it leads their tab bar.
const dietitianTabs = [
  reviewTab,
  { to: "/meals", label: "Meals", icon: UtensilsCrossed },
  { to: "/inbody", label: "InBody", icon: Activity },
  { to: "/progress", label: "Progress", icon: LineChart },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function AppNav() {
  const location = useLocation();
  const tabs = getRole() === "dietitian" ? dietitianTabs : ownerTabs;
  const active =
    tabs.find(
      ({ to }) => location.pathname === to || location.pathname.startsWith(`${to}/`),
    )?.to ?? null;

  // A floating capsule; the selected tab is a glass lens that travels
  // between items (GlassLens on our own router links).
  return (
    <nav
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]"
      aria-label="Main"
    >
      <div
        role="tablist"
        className="glass-nav pointer-events-auto relative isolate flex w-full max-w-md gap-1 rounded-[1.75rem] border border-white/70 p-1.5 shadow-[0_18px_40px_-18px_oklch(0.25_0.06_265/0.45),0_1px_2px_oklch(0.25_0.03_265/0.08)]"
      >
        <GlassLens value={active} />
        {tabs.map(({ to, label, icon: Icon }) => {
          const selected = to === active;
          return (
            <Link
              key={to}
              to={to}
              role="tab"
              aria-selected={selected}
              className={cn(
                "relative flex flex-1 select-none flex-col items-center gap-0.5 rounded-[1.375rem] py-2 text-[0.6875rem] font-semibold tracking-[-0.005em]",
                selected
                  ? "text-primary [[data-glass-traveling]_&]:text-muted-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {selected && (
                <span
                  aria-hidden
                  data-glass-highlight=""
                  className="absolute inset-0 rounded-[1.375rem] bg-white shadow-sm [[data-glass-moving]_&]:opacity-0"
                />
              )}
              <Icon className="relative z-20 h-[1.35rem] w-[1.35rem]" strokeWidth={selected ? 2.3 : 1.9} />
              <span className="relative z-20">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
