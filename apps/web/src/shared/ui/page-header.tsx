import type { ReactNode } from "react";
import { cn } from "~/shared/utils";

export function PageHeader({
  title,
  titleId,
  actions,
  className,
}: {
  title: ReactNode;
  titleId?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "mb-5 flex flex-col items-start justify-center gap-3 border-b pb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
        className,
      )}
    >
      <h1 id={titleId} className="flex min-h-11 min-w-0 items-center">
        {title}
      </h1>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
