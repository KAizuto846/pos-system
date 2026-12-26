"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement> & { containerClassName?: string; fitScreen?: boolean }
>(({ className, containerClassName, fitScreen, ...props }, ref) => {
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const [fitHeight, setFitHeight] = React.useState<number | undefined>(undefined);

  // FEAT-03 (corregido): alto estable que nunca excede la pantalla. Se mide la
  // posicion de la tabla DENTRO de su contenedor con scroll (no en el viewport),
  // asi desplazarse con la rueda no cambia el alto ni provoca saltos.
  React.useEffect(() => {
    if (!fitScreen) return;
    const el = wrapRef.current;
    if (!el) return;

    // Se usa el contenedor con scroll MÁS EXTERNO (el de la página), no el
    // envoltorio inmediato de la tabla: medir contra el envoltorio hacía que
    // la tabla se encogiera sola en cada medición.
    let scroller: HTMLElement | null = null;
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const cs = window.getComputedStyle(p);
      if (/(auto|scroll)/.test(cs.overflowY)) scroller = p;
    }

    const measure = () => {
      const er = el.getBoundingClientRect();
      let available: number;
      if (scroller) {
        const sr = scroller.getBoundingClientRect();
        const offset = er.top - sr.top + scroller.scrollTop;
        available = scroller.clientHeight - offset - 16;
      } else {
        const docTop = er.top + window.scrollY;
        available = window.innerHeight - docTop - 20;
      }
      const next = Math.max(140, Math.floor(available));
      setFitHeight((prev) => (prev === next ? prev : next));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    if (scroller) ro.observe(scroller);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [fitScreen]);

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
