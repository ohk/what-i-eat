import type { ReactNode } from "react";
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
}

export function AppShell({
  title,
  subtitle,
  action,
  children,
  className,
  fab,
  showUnits = false,
}: AppShellProps) {
  return (
    <div className={cn("min-h-dvh bg-background safe-top", className)}>
      <header className="glass-nav sticky top-0 z-40 border-b border-border/50">
        <div className="mx-auto flex max-w-2xl items-end justify-between gap-4 px-4 pb-3 pt-4 lg:max-w-5xl">
          <div className="min-w-0">
            {subtitle && (
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {subtitle}
              </p>
            )}
            <h1 className="truncate text-[1.75rem] font-bold tracking-tight">
              {title}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {showUnits && <UnitToggle />}
            {action}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-4 pb-28 safe-bottom lg:max-w-5xl">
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
