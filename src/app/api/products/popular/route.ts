import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';

/** Productos más vendidos de los últimos 30 días (para mosaicos del POS). */
export async function GET() {
 try {
 const session = await auth();
 if (!session?.user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
 const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
 const grouped = await prisma.saleItem.groupBy({
 by: ['productId'],
 where: { sale: { createdAt: { gte: since } } },
 _sum: { quantity: true },
 orderBy: { _sum: { quantity: 'desc' } },
 take: 8,
 });
 const ids = grouped.map((g) => g.productId);
 if (ids.length === 0) return NextResponse.json({ products: [] });
 const rows = await prisma.product.findMany({
 where: { id: { in: ids }, active: true },
 select: { id: true, name: true, barcode: true, price: true, stock: true },
 });
 const byId = new Map(rows.map((r) => [r.id, r]));
 const products = grouped
 .map((g) => byId.get(g.productId))
 .filter((p): p is NonNullable<typeof p> => Boolean(p));
 return NextResponse.json({ products });
 } catch {
 return NextResponse.json({ products: [] });
 }
}
