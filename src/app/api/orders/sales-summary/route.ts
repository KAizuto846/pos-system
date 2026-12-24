import { auth } from "@/lib/auth";
import { isHelperRole, helperForbidden } from "@/lib/roles";
import { getSupplierSales } from "@/lib/supplier-sales";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (isHelperRole(session.user.role)) {
      return helperForbidden("pedidos");
    }

    const { searchParams } = new URL(request.url);
    const supplierId = searchParams.get("supplierId");
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");
    const timeFrom = searchParams.get("timeFrom") || "00:00";
    const timeTo = searchParams.get("timeTo") || "23:59";

    if (!supplierId || !dateFrom || !dateTo) {
      return Response.json(
        { error: "Se requieren supplierId, dateFrom y dateTo" },
        { status: 400 }
      );
    }

    const sid = parseInt(supplierId);
    if (isNaN(sid)) {
      return Response.json({ error: "supplierId inválido" }, { status: 400 });
    }

 // Construir fechas con horas. Los <input type="time"> pueden mandar
 // HH:MM o HH:MM:SS (p. ej. 09:46:43); antes se agregaba ":00" siempre y
 // un valor con segundos producía "09:46:43:00" → Invalid Date.
 const parseLocal = (date: string, time: string, endOfRange: boolean): Date | null => {
 const d = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
 if (!d) return null;
 const tm = (time || "").trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
 if (!tm) return null;
 const [y, mo, da] = [Number(d[1]), Number(d[2]), Number(d[3])];
 const h = Number(tm[1]), mi = Number(tm[2]);
 if (h > 23 || mi > 59 || mo < 1 || mo > 12 || da < 1 || da > 31) return null;
 const sec = tm[3] !== undefined ? Number(tm[3]) : endOfRange ? 59 : 0;
 if (sec > 59) return null;
 const dt = new Date(y, mo - 1, da, h, mi, sec, endOfRange ? 999 : 0);
 return isNaN(dt.getTime()) ? null : dt;
 };
 const fromDate = parseLocal(dateFrom, timeFrom, false);
 const toDate = parseLocal(dateTo, timeTo, true);

 if (!fromDate || !toDate || fromDate.getTime() > toDate.getTime()) {
 return Response.json({ error: "Fechas inválidas" }, { status: 400 });
 }

    const result = await getSupplierSales(sid, fromDate, toDate);

    return Response.json({
      supplierId: sid,
      dateFrom: fromDate.toISOString(),
      dateTo: toDate.toISOString(),
      totalProducts: result.length,
      totalUnits: result.reduce((s, p) => s + (p.totalSoldUnits ?? p.totalSold), 0),
      products: result,
    });
  } catch (error) {
    console.error("Error getting sales by supplier:", error);
    return Response.json(
      { error: "Error al obtener ventas del proveedor" },
      { status: 500 }
    );
  }
}
