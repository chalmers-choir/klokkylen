import type { ReactNode } from "react";
import { cn } from "~/shared/utils";

export function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="status" className={cn("rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground", className)}>
      {children}
    </p>
  );
}
