"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption font-medium leading-normal transition-colors focus:outline-none",
  {
    variants: {
      variant: {
        default:
          "bg-primary/10 text-ok-700 ring-1 ring-inset ring-primary/25",
        secondary:
          "bg-surface-3 text-fg-muted",
        destructive:
          "bg-danger-500/10 text-danger-700 ring-1 ring-inset ring-danger-500/25",
        outline:
          "text-fg-muted ring-1 ring-inset ring-line",
        warning:
          "bg-warn-500/10 text-warn-700 ring-1 ring-inset ring-warn-500/25",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
