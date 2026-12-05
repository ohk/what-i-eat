import type { ReactNode } from "react";
import { InboxButton } from "@/components/InboxButton";
import { LocationPrompt } from "@/components/LocationPrompt";
import { UnitToggle } from "@/components/UnitToggle";
import { cn } from "@/lib/utils";

interface AppShellProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  fab?: ReactNode;
  showUnits?: boolean;
  /** Wider content column on large screens (data-dense pages). */
  wide?: boolean;
}

export function AppShell({
  title,
  subtitle,
  action,
  children,
  className,
  fab,
  showUnits = false,
  wide = false,
}: AppShellProps) {
  const width = wide ? "lg:max-w-6xl xl:max-w-7xl" : "lg:max-w-5xl";
  return (
    <div className={cn("min-h-dvh safe-top", className)}>
      <header className="glass-nav sticky top-0 z-40 border-b border-white/60 shadow-[0_1px_0_oklch(0.3_0.03_265/0.05)]">
        <div className={cn("mx-auto flex max-w-2xl items-end justify-between gap-4 px-4 pb-3 pt-4", width)}>
          <div className="min-w-0">
            {subtitle && (
              <p className="text-[0.8125rem] font-medium text-muted-foreground">
                {subtitle}
              </p>
            )}
            <h1 className="truncate text-[1.875rem] font-bold leading-tight tracking-[-0.035em]">
              {title}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {showUnits && <UnitToggle />}
            <InboxButton />
            {action}
          </div>
        </div>
      </header>
      <main className={cn("mx-auto max-w-2xl px-4 py-4 pb-nav", width)}>
        <LocationPrompt />
        {children}
      </main>
      {fab}
    </div>
  );
}

interface InsetSectionProps {
  label: string;
  children: ReactNode;
  className?: string;
}

export function InsetSection({ label, children, className }: InsetSectionProps) {
  return (
    <section className={cn("mb-5", className)}>
      <p className="section-label">{label}</p>
      <div className="inset-group">{children}</div>
    </section>
  );
}
