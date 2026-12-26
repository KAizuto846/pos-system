import { MAIL } from "@/lib/palette";

// Resumen de cierre de turno (DISENO-MEJORAS-13 §6) — puro y testeable.
// Se calcula al vuelo desde el corte + su JSON (details / byPaymentMethod),
// sin guardar otra copia en la BD.

export interface ShiftSummaryInput {
  reportId: number;
  userName: string;
  startDate: Date;
  endDate: Date;
  totalSales: number;
  totalAmount: number;
  totalRefunds: number;
  refundAmount: number;
  totalTax: number;
  netAmount: number;
  openingAmount: number;
  cashDelivered: number | null;
  cashLeft: number | null;
  byPaymentMethod: string;
  details: string;
}

export interface ShiftSummary {
  title: string;
  kpis: {
    sales: number;
    amount: number;
    net: number;
    tax: number;
    refunds: number;
    refundAmount: number;
    ticketAvg: number | null;
    cashDifference: number | null;
  };
  payments: Array<{ name: string; count: number; total: number; pct: number }>;
  topProducts: Array<{ name: string; quantity: number }>;
  cash: {
    opening: number;
    cashSales: number;
    withdrawn: number;
    expected: number;
    delivered: number | null;
    left: number | null;
    difference: number | null;
  } | null;
  whatsappText: string;
  html: string;
  csv: string;
}

function money(n: number): string {
  const value = Number(n) || 0;
  const abs = Math.abs(value).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}$${abs}`;
}

const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function shortDate(d: Date): string {
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function safeJson<T>(raw: string, fallback: T): T {
  try {
    const parsed = JSON.parse(raw || '');
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

export function buildShiftSummary(i: ShiftSummaryInput): ShiftSummary {
  const ticketAvg = i.totalSales > 0 ? Math.round((i.totalAmount / i.totalSales) * 100) / 100 : null;
  const pm = safeJson<Record<string, { count?: number; total?: number }>>(i.byPaymentMethod, {});
  const pmTotal = Object.values(pm).reduce((s, v) => s + (Number(v.total) || 0), 0);
  const payments = Object.entries(pm)
    .map(([name, v]) => ({
      name,
      count: Number(v.count) || 0,
      total: Math.round((Number(v.total) || 0) * 100) / 100,
      pct: pmTotal > 0 ? Math.round(((Number(v.total) || 0) / pmTotal) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total);

  const details = safeJson<{
    products?: Array<{ name?: string; quantity?: number }>;
    entries?: Array<{ type?: string; amount?: number; description?: string }>;
  }>(i.details, {});
  const topProducts = (details.products || [])
    .map((p) => ({ name: p.name ?? 'Producto', quantity: Number(p.quantity) || 0 }))
    .filter((p) => p.quantity > 0)
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 5);

  const hasCash = i.cashDelivered !== null || i.cashLeft !== null;
  const cashSales =
    Object.entries(pm).find(([name]) => name.toLowerCase().includes('efectivo'))?.[1]?.total ?? 0;
  const entries = details.entries || [];
  // Retiros de caja registrados en el turno (egresos de caja fuerte).
  const withdrawn = entries
    .filter((e) => e.type === 'out' || e.type === 'withdrawal')
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const expected = Math.round((i.openingAmount + cashSales - withdrawn) * 100) / 100;
  const cash:
    | {
        opening: number;
        cashSales: number;
        withdrawn: number;
        expected: number;
        delivered: number | null;
        left: number | null;
        difference: number | null;
      }
    | null = hasCash
    ? {
        opening: i.openingAmount,
        cashSales: Math.round((Number(cashSales) || 0) * 100) / 100,
        withdrawn: Math.round(withdrawn * 100) / 100,
        expected,
        delivered: i.cashDelivered,
        left: i.cashLeft,
        difference:
          i.cashLeft !== null && i.cashLeft !== undefined ? Math.round((i.cashLeft - expected) * 100) / 100 : null,
      }
    : null;

  const title = `Cierre de turno · ${shortDate(i.endDate)} · ${i.userName}`;
  const paymentLine = payments.map((p) => `${p.name} ${money(p.total)}`).join(' · ') || 'sin pagos';
  const lines: string[] = [
    `*${title}*`,
    `Ventas: ${i.totalSales} (${money(i.totalAmount)})`,
    `Ganancias: ${money(i.netAmount)} · Impuestos: ${money(i.totalTax)}`,
    i.totalRefunds > 0 ? `Reembolsos: ${i.totalRefunds} (−${money(i.refundAmount)})` : 'Reembolsos: 0',
    `Ticket promedio: ${ticketAvg === null ? '—' : money(ticketAvg)}`,
    `Pagos: ${paymentLine}`,
  ];
  if (cash) {
    const parts = [`abrió ${money(cash.opening)}`];
    if (cash.delivered !== null) parts.push(`entregó ${money(cash.delivered)}`);
    if (cash.left !== null) parts.push(`dejó ${money(cash.left)}`);
    if (cash.difference !== null) parts.push(`diferencia ${money(cash.difference)}`);
    lines.push(`Caja: ${parts.join(' · ')}`);
  }
  const whatsappText = lines.join('\n');

  const kpiRows = [
    ['Ventas', `${i.totalSales} tickets`],
    ['Monto vendido', money(i.totalAmount)],
    ['Ganancia neta', money(i.netAmount)],
    ['Impuestos', money(i.totalTax)],
    ['Reembolsos', `${i.totalRefunds} · −${money(i.refundAmount)}`],
    ['Ticket promedio', ticketAvg === null ? '—' : money(ticketAvg)],
  ];

  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:${MAIL.ink};background:${MAIL.bg};padding:24px">
<h2 style="margin:0 0 4px">${escapeHtml(title)}</h2>
<p style="color:${MAIL.muted};margin:0 0 16px">${escapeHtml(i.startDate.toLocaleString('es-MX'))} → ${escapeHtml(i.endDate.toLocaleString('es-MX'))}</p>
<table style="border-collapse:collapse;width:100%;max-width:560px;background:${MAIL.surface};border:1px solid ${MAIL.border}">
${kpiRows.map(([k, v]) => `<tr><td style="padding:8px 12px;color:${MAIL.muted};border-bottom:1px solid ${MAIL.borderSoft}">${escapeHtml(k)}</td><td style="padding:8px 12px;text-align:right;font-weight:600;border-bottom:1px solid ${MAIL.borderSoft}">${escapeHtml(v)}</td></tr>`).join('')}
${cash ? `<tr><td style="padding:8px 12px;color:${MAIL.muted}">Caja: abrió / entregó / dejó</td><td style="padding:8px 12px;text-align:right">${money(cash.opening)} / ${cash.delivered === null ? '—' : money(cash.delivered)} / ${cash.left === null ? '—' : money(cash.left)}</td></tr>` : ''}
</table>
<h3 style="margin:20px 0 8px;font-size:15px">Métodos de pago</h3>
<table style="border-collapse:collapse;width:100%;max-width:560px;background:${MAIL.surface};border:1px solid ${MAIL.border}">
<tr><th style="text-align:left;padding:8px 12px;border-bottom:1px solid ${MAIL.border}">Método</th><th style="text-align:right;padding:8px 12px;border-bottom:1px solid ${MAIL.border}">Tickets</th><th style="text-align:right;padding:8px 12px;border-bottom:1px solid ${MAIL.border}">Total</th></tr>
${payments.map((p) => `<tr><td style="padding:8px 12px">${escapeHtml(p.name)}</td><td style="padding:8px 12px;text-align:right">${p.count}</td><td style="padding:8px 12px;text-align:right">${money(p.total)}</td></tr>`).join('')}
</table>
${topProducts.length ? `<h3 style="margin:20px 0 8px;font-size:15px">Más vendidos</h3><ul style="margin:0;padding-left:18px;color:${MAIL.text}">${topProducts.map((p) => `<li>${escapeHtml(p.name)} — ${p.quantity}</li>`).join('')}</ul>` : ''}
<p style="color:${MAIL.subtle};font-size:11px;margin-top:16px">Enviado desde Helios · corte #${i.reportId}</p>
</body></html>`;

  const csv = [
    'Corte,Inicio,Fin,Cajero,Tickets,Monto,Ganancia,Impuestos,Reembolsos,Monto reembolsado',
    [
      i.reportId,
      i.startDate.toISOString(),
      i.endDate.toISOString(),
      `"${(i.userName || '').replace(/"/g, '""')}"`,
      i.totalSales,
      i.totalAmount.toFixed(2),
      i.netAmount.toFixed(2),
      i.totalTax.toFixed(2),
      i.totalRefunds,
      i.refundAmount.toFixed(2),
    ].join(','),
  ].join('\n');

  return {
    title,
    kpis: {
      sales: i.totalSales,
      amount: i.totalAmount,
      net: i.netAmount,
      tax: i.totalTax,
      refunds: i.totalRefunds,
      refundAmount: i.refundAmount,
      ticketAvg,
      cashDifference: cash?.difference ?? null,
    },
    payments,
    topProducts,
    cash,
    whatsappText,
    html,
    csv,
  };
}
