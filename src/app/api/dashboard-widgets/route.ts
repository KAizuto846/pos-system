import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { DASHBOARD_WIDGETS, DEFAULT_DASHBOARD_WIDGETS, normalizeWidgets } from '@/lib/dashboard-widgets';

const KEY = 'dashboard.widgets';

async function readWidgets(): Promise<string[]> {
 try {
 const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
 if (!row) return DEFAULT_DASHBOARD_WIDGETS;
 return normalizeWidgets(JSON.parse(row.value));
 } catch {
 return DEFAULT_DASHBOARD_WIDGETS;
 }
}

export async function GET() {
 const session = await auth();
 if (!session?.user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
 const widgets = await readWidgets();
 return NextResponse.json({ widgets, available: DASHBOARD_WIDGETS });
}

export async function PUT(request: Request) {
 const session = await auth();
 if (!session?.user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
 if (session.user.role !== 'ADMIN') return NextResponse.json({ error: 'Solo un administrador' }, { status: 403 });
 const body = (await request.json().catch(() => null)) as { widgets?: unknown } | null;
 if (!body || !Array.isArray(body.widgets)) {
 return NextResponse.json({ error: 'Lista de widgets inválida' }, { status: 400 });
 }
 const widgets = normalizeWidgets(body.widgets);
 await prisma.appSetting.upsert({
 where: { key: KEY },
 update: { value: JSON.stringify(widgets) },
 create: { key: KEY, value: JSON.stringify(widgets) },
 });
 return NextResponse.json({ widgets });
}
