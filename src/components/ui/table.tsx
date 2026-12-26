"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement> & { containerClassName?: string; fitScreen?: boolean }
>(({ className, containerClassName, fitScreen, ...props }, ref) => {
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const [fitHeight, setFitHeight] = React.useState<number | undefined>(undefined);

  // FEAT-03: la tabla nunca es mas alta que la pantalla. Se mide el espacio
  // disponible (alto de ventana - posicion de la tabla) y se recalcula al
  // redimensionar la ventana o cuando cambia el layout.
  const measure = React.useCallback(() => {
    if (!fitScreen) return;
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const available = Math.max(180, Math.floor(window.innerHeight - rect.top - 20));
    setFitHeight((prev) => (prev === available ? prev : available));
  }, [fitScreen]);

  React.useLayoutEffect(() => {
    if (!fitScreen) return;
    measure();
  });

  React.useEffect(() => {
    if (!fitScreen) return;
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [fitScreen, measure]);

  return (
    <div
      ref={wrapRef}
      className={cn("relative w-full overflow-auto", containerClassName)}
      style={fitScreen ? { maxHeight: fitHeight, overflowY: "auto" } : undefined}
    >
      <table
        ref={ref}
        className={cn("w-full caption-bottom text-body text-fg", className)}
        {...props}
      />
    </div>
  );
});
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead
    ref={ref}
    className={cn("sticky top-0 z-10 bg-surface [&_tr]:border-b [&_tr]:border-line", className)}
    {...props}
  />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("[&_tr:last-child]:border-0", className)}
    {...props}
  />
));
TableBody.displayName = "TableBody";

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b border-line/60 transition-colors hover:bg-fg/[0.035] data-[state=selected]:bg-primary/[0.08]",
      className
    )}
    {...props}
  />
));
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "h-9 px-3 text-left align-middle text-caption font-medium text-fg-subtle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      className
    )}
    {...props}
  />
));
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      "px-3 py-2.5 align-middle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      className
    )}
    {...props}
  />
));
TableCell.displayName = "TableCell";

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell };
