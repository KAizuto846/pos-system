"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import toast, { Toaster, useToasterStore } from "react-hot-toast";

// Re-export the toast function directly
export { toast };

// Pre-styled toast helpers
export const showToast = {
  success: (message: string) => toast.success(message, darkToastOptions),
  error: (message: string) => toast.error(message, darkToastOptions),
  custom: (message: string) => toast(message, darkToastOptions),
  loading: (message: string) => toast.loading(message, darkToastOptions),
  dismiss: (toastId?: string) => toast.dismiss(toastId),
};

const darkToastOptions = {
  style: {
    background: "var(--color-surface)",
    color: "var(--color-fg)",
    border: "1px solid var(--color-line)",
    borderRadius: "var(--radius-md)",
    fontSize: "13px",
    boxShadow: "var(--shadow-float)",
  },
  success: {
    iconTheme: {
      primary: "var(--color-brand)",
      secondary: "var(--color-primary-foreground)",
    },
  },
  error: {
    iconTheme: {
      primary: "var(--color-destructive)",
      secondary: "var(--color-primary-foreground)",
    },
  },
};

// The Toaster component to render in the app layout
export function ToasterProvider() {
  return (
    <Toaster
      position="top-right"
      toastOptions={{
        ...darkToastOptions,
        duration: 3000,
      }}
    />
  );
}

// Hook to get current toasts
export function useToasts() {
  const { toasts } = useToasterStore();
  return toasts;
}

// Toast component for custom rendering
interface ToastProps {
  message: string;
  type?: "success" | "error" | "default";
  className?: string;
}

const Toast = React.forwardRef<HTMLDivElement, ToastProps>(
  ({ message, type = "default", className, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          "pointer-events-auto flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-small text-fg shadow-float",
          type === "success" && "border-brand/30",
          type === "error" && "border-danger-500/30",
          className
        )}
        {...props}
      >
        {message}
      </div>
    );
  }
);
Toast.displayName = "Toast";

export { Toast };