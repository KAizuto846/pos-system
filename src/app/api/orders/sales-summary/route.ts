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

    // Construir fechas con horas
    const fromDate = new Date(`${dateFrom}T${timeFrom}:00`);
    const toDate = new Date(`${dateTo}T${timeTo}:59`);

    if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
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
