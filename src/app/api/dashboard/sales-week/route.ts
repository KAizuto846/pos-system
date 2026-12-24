import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

// GET /api/dashboard/sales-week — ventas de los últimos 7 días (incluido hoy)
// agrupadas por día local: { days: [{ date, label, revenue, count }] }.
// Alimenta el widget "Ventas de la semana" del dashboard.
export const dynamic = "force-dynamic";

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);

    const sales = await prisma.sale.findMany({
      where: { createdAt: { gte: start } },
      select: { total: true, createdAt: true },
    });

    const days: Array<{ date: string; label: string; revenue: number; count: number }> = [];
    const index = new Map<string, number>();
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = dayKey(d);
      index.set(key, days.length);
      days.push({
        date: key,
        label: d.toLocaleDateString("es-MX", { weekday: "short" }).replace(".", ""),
        revenue: 0,
        count: 0,
      });
    }

    for (const s of sales) {
      const day = days[index.get(dayKey(new Date(s.createdAt))) ?? -1];
      if (day) {
        day.revenue += Number(s.total) || 0;
        day.count += 1;
      }
    }

    return Response.json({ days });
  } catch (e) {
    console.error("Error GET /api/dashboard/sales-week:", e);
    return Response.json({ error: "No se pudo cargar las ventas de la semana" }, { status: 500 });
  }
}
