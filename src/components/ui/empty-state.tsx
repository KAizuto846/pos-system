"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Estado vacío único: siempre dice qué hacer o por qué está vacío. */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 py-10 text-center",
        className
      )}
    >
      <Icon className="h-10 w-10 text-line-strong" aria-hidden />
      <p className="text-body font-medium text-fg">{title}</p>
      {hint && <p className="max-w-sm text-small text-fg-subtle">{hint}</p>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
