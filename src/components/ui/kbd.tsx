import * as React from "react";
import { cn } from "@/lib/utils";

/** Tecla de atajo, una sola para toda la app. */
export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
 return (
 <kbd
 className={cn(
 "inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-line-strong bg-surface px-1.5 font-mono text-caption font-medium text-fg-muted shadow-card",
 className
 )}
 >
 {children}
 </kbd>
 );
}
