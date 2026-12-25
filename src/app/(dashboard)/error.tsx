"use client";

// Red de seguridad del área privada: si una pantalla revienta al renderizar,
// Next mostraba un hueco en blanco imposible de diagnosticar en la máquina del
// cliente. Aquí se muestra el error con la opción de reintentar.
import { useEffect } from "react";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[dashboard]", error);
  }, [error]);

  return (
    <div className="mx-auto max-w-xl space-y-3 rounded-xl border border-danger-600/50 bg-danger-600/15 px-5 py-6 text-sm text-danger-700">
      <h2 className="text-base font-semibold text-danger-700">Esta pantalla no se pudo cargar</h2>
      <p className="text-xs break-words">{error.message || "Error desconocido"}</p>
      {error.digest ? <p className="text-caption text-fg-muted">Código: {error.digest}</p> : null}
      <div className="flex gap-3 pt-1">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
        >
          Reintentar
        </button>
        <button
          type="button"
          onClick={() => window.location.assign("/")}
          className="text-xs font-semibold underline"
        >
          Ir al inicio
        </button>
      </div>
    </div>
  );
}
