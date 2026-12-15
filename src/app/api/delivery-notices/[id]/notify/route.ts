import { auth } from "@/lib/auth";
import { notifyDeliveryNoticeById } from "@/lib/delivery-notice-wa";

// POST /api/delivery-notices/[id]/notify — «Reenviar aviso» por WhatsApp (§7.3).
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

  const { id } = await params;
  const nid = parseInt(id, 10);
  if (!Number.isInteger(nid)) return Response.json({ error: "ID inválido" }, { status: 400 });

  const res = await notifyDeliveryNoticeById(nid);
  if (!res.ok) return Response.json({ error: res.error || "No se pudo reenviar" }, { status: 400 });
  return Response.json({ ok: true });
}
