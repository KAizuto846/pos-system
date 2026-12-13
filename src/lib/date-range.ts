// Interpretación de fechas de filtro. Regla:
// - "YYYY-MM-DD" (solo fecha) = día LOCAL completo. `new Date("YYYY-MM-DD")`
//   NO sirve: JavaScript lo interpreta como UTC y en México eso cae el día
//   anterior a las 18:00, corriendo todo el rango seis horas.
// - Cadena con hora ("YYYY-MM-DDTHH:mm" o con espacio) = hora local tal cual.
// - Cadena con zona explícita (Z u offset) = se respeta.
//
// `edge` decide si el límite es el inicio o el fin del día cuando solo hay
// fecha: fin = 23:59:59.999, para que el día completo quede incluido.

export function parseLocalDate(value: string | null | undefined, edge: "start" | "end"): Date | null {
  if (!value) return null;
  const s = String(value).trim();
  if (!s) return null;

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]);
    const d = Number(dateOnly[3]);
    return edge === "start"
      ? new Date(y, m - 1, d, 0, 0, 0, 0)
      : new Date(y, m - 1, d, 23, 59, 59, 999);
  }

  const dt = new Date(s);
  return isNaN(dt.getTime()) ? null : dt;
}

// Fecha local en formato YYYY-MM-DD (para agrupar por día sin cruzar a UTC).
export function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
