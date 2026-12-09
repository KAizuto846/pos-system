import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// PUT /api/me/theme — guarda la preferencia de tema del usuario autenticado
// ("light" | "dark"). Se recuerda por usuario y se aplica al iniciar sesión.
export async function PUT(request: Request) {
 try {
 const session = await auth();
 if (!session?.user) {
 return NextResponse.json({ error: "No autorizado" }, { status: 401 });
 }
 const { theme } = (await request.json()) as { theme?: string };
 if (theme !== "light" && theme !== "dark") {
 return NextResponse.json(
 { error: "Valor inválido: usa \"light\" o \"dark\"" },
 { status: 400 }
 );
 }
 await prisma.user.update({
 where: { id: Number(session.user.id) },
 data: { theme },
 });
 return NextResponse.json({ ok: true, theme });
 } catch (e) {
 return NextResponse.json(
 { error: e instanceof Error ? e.message : "Error" },
 { status: 500 }
 );
 }
}

// GET /api/me/theme — tema guardado del usuario actual
export async function GET() {
 try {
 const session = await auth();
 if (!session?.user) {
 return NextResponse.json({ error: "No autorizado" }, { status: 401 });
 }
 const user = await prisma.user.findUnique({
 where: { id: Number(session.user.id) },
 select: { theme: true },
 });
 return NextResponse.json({ theme: user?.theme ?? "light" });
 } catch (e) {
 return NextResponse.json(
 { error: e instanceof Error ? e.message : "Error" },
 { status: 500 }
 );
 }
}
