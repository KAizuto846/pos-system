import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { priceCart, type CartLine } from "@/lib/pricing";
import { loadRulesForPricing } from "@/lib/discount-rules";

// POST /api/pricing/preview — calcula descuentos con el MISMO motor que se
// usará al cobrar (§9.3): el POS llama aquí en vez de duplicar la lógica.
// Body: { lines: [{ productId, quantity }], customerTier?, paymentMethodName?, couponCode?, customerId? }
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

    const body = await request.json().catch(() => null);
    if (!body || !Array.isArray(body.lines) || body.lines.length === 0) {
      return Response.json({ error: "Envíalo con al menos una línea" }, { status: 400 });
    }
    if (body.lines.length > 200) return Response.json({ error: "Máximo 200 líneas" }, { status: 400 });

    const wanted: Array<{ productId: number; quantity: number }> = body.lines
      .map((l: { productId?: unknown; quantity?: unknown }) => ({ productId: Number(l.productId), quantity: Number(l.quantity) }))
      .filter((l: { productId: number; quantity: number }) => Number.isInteger(l.productId) && Number.isInteger(l.quantity) && l.quantity > 0);
    if (wanted.length === 0) return Response.json({ error: "Líneas inválidas" }, { status: 400 });

    const products = await prisma.product.findMany({
      where: { id: { in: wanted.map((w) => w.productId) } },
      select: { id: true, price: true, cost: true, departmentId: true, supplierId: true, productLines: { select: { supplierId: true }, take: 1 } },
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    const lines: CartLine[] = wanted
      .filter((w) => byId.has(w.productId))
      .map((w) => {
        const p = byId.get(w.productId)!;
        return {
          productId: p.id,
          departmentId: p.departmentId,
          supplierId: p.supplierId ?? p.productLines[0]?.supplierId ?? null,
          price: p.price,
          cost: p.cost,
          quantity: w.quantity,
        };
      });

    const rules = await loadRulesForPricing();
    const result = priceCart(lines, rules, {
      now: new Date(),
      customerTier: typeof body.customerTier === "string" ? body.customerTier : null,
      paymentMethodName: typeof body.paymentMethodName === "string" ? body.paymentMethodName : null,
      couponCode: typeof body.couponCode === "string" && body.couponCode.trim() ? body.couponCode.trim().toUpperCase() : null,
      firstPurchase: body.firstPurchase === true,
      role: session.user.role === "ADMIN" ? "ADMIN" : session.user.role === "CASHIER" ? "CASHIER" : "HELPER",
      });

    // Explicación legible por regla aplicada (para «Ahorras $X» del checkout).
    const explanation = result.discounts.map((d) => ({
      ruleId: d.ruleId,
      name: d.name,
      amount: d.amount,
      text: `${d.name}: ahorras $${d.amount.toFixed(2)}`,
    }));

    return Response.json({ ...result, explanation });
  } catch (e) {
    console.error("pricing preview:", e);
    return Response.json({ error: "Error al calcular los descuentos" }, { status: 500 });
  }
}
