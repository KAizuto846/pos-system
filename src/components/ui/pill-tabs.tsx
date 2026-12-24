'use client';

// Rail de píldoras segmentadas (filtros de Productos, pestañas de
// Proveedores/Departamentos, secciones de Configuración).
// Importante para el tema oscuro: la píldora activa usa `bg-fg text-canvas`
// (tinta clara sobre texto oscuro en claro; claro sobre oscuro en oscuro),
// nunca un color fijo como `#f7f4ee` que desaparecía en modo oscuro.

import type { ComponentType } from 'react';
import { cn } from '@/lib/utils';

export interface PillTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  count?: number;
  /** Clase del puntito de color (p. ej. "bg-warn-500"). */
  dotClassName?: string;
}

interface PillTabsProps<T extends string> {
  items: PillTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
}: PillTabsProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex w-fit max-w-full flex-wrap items-center gap-1 self-start rounded-2xl border border-line bg-surface-2 p-1 shadow-card',
        className
      )}
    >
      {items.map((item) => {
        const on = item.id === value;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(item.id)}
            className={cn(
              'group inline-flex cursor-pointer items-center gap-2 rounded-full px-3.5 py-1.5 text-small transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40',
              on
                ? 'bg-fg text-canvas shadow-card'
                : 'text-fg-muted hover:bg-surface hover:text-fg'
            )}
          >
            {item.dotClassName && (
              <span
                className={cn(
                  'h-1.5 w-1.5 shrink-0 rounded-full',
                  item.dotClassName,
                  on ? 'opacity-100' : 'opacity-60 group-hover:opacity-100'
                )}
              />
            )}
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
            <span className="whitespace-nowrap font-medium">{item.label}</span>
            {typeof item.count === 'number' && (
              <span
                className={cn(
                  'min-w-6 rounded-full px-1.5 py-0.5 text-center font-mono text-[11px] leading-none tabular-nums',
                  on ? 'bg-canvas/20 text-canvas' : 'bg-line/60 text-fg-muted'
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Botón píldora suelto (acciones junto al rail: Más filtros, Escanear, Limpiar). */
export function PillButton({
  children,
  active = false,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-small font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40',
        active
          ? 'border-transparent bg-fg text-canvas shadow-card'
          : 'border-line bg-surface text-fg-muted hover:bg-surface-3 hover:text-fg',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
