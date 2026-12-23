"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Carga uniforme con rol accesible (se anuncia a lectores de pantalla). */
export function LoadingState({
  label = "Cargando…",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center justify-center gap-2 py-8 text-small text-fg-muted",
        className
      )}
    >
      <Loader2 className="h-4 w-4 animate-spin text-fg-subtle" aria-hidden />
      <span>{label}</span>
    </div>
  );
}
