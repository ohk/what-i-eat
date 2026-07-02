import {
  Activity,
  CalendarRange,
  LineChart,
  Settings,
  UtensilsCrossed,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";

const tabs = [
  { to: "/meals", label: "Meals", icon: UtensilsCrossed },
  { to: "/inbody", label: "InBody", icon: Activity },
  { to: "/progress", label: "Progress", icon: LineChart },
  { to: "/report", label: "Report", icon: CalendarRange },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppNav() {
  const location = useLocation();

  return (
    <nav className="glass-nav fixed inset-x-0 bottom-0 z-40 border-t border-border/50 safe-bottom">
      <div className="mx-auto flex max-w-2xl lg:max-w-5xl">
        {tabs.map(({ to, label, icon: Icon }) => {
          const active =
            location.pathname === to || location.pathname.startsWith(`${to}/`);
          return (
            <Link
              key={to}
              to={to}
              className={cn(
                "flex flex-1 flex-col items-center gap-1 py-2.5 text-xs font-medium transition-colors",
                active
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-5 w-5" strokeWidth={active ? 2.25 : 2} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
