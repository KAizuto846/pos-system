import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getTaxRules, computeTaxStates } from "@/lib/tax-rule";

// GET /api/tax/status - estado actual de TODOS los impuestos para el POS (cualquier usuario)
// Incluye `rules` (multi-impuesto) y campos legacy de la primera regla activa.
export async function GET() {
 try {
 const session = await auth();
 if (!session?.user) {
 return NextResponse.json({ error: "No autorizado" }, { status: 401 });
 }
 const rules = await getTaxRules();
 const state = computeTaxStates(rules);
 return NextResponse.json(state);
 } catch (e) {
 return NextResponse.json(
 { error: e instanceof Error ? e.message : "Error" },
 { status: 500 }
 );
 }
}
