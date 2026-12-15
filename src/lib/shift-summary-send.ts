// Envío del resumen de cierre de turno por correo (DISENO-MEJORAS-13 §6).
// Reutiliza el SMTP configurado en Reportes → correo (getEmailReportConfig).
import { prisma } from '@/lib/db';
import { getEmailReportConfig, createTransporter } from '@/lib/email-reports';
import { buildShiftSummary, type ShiftSummary } from './shift-summary';

export interface ShiftSummarySendResult {
  ok: boolean;
  sent?: number;
  error?: string;
  alreadySent?: boolean;
  channels?: string;
}

export async function loadShiftSummary(
  reportId: number
): Promise<{ reportId: number; userName: string; summary: ShiftSummary; sentChannels: string; sentAt: Date | null } | null> {
  const r = await prisma.shiftReport.findUnique({
    where: { id: reportId },
    include: { user: { select: { name: true, username: true } } },
  });
  if (!r) return null;

  const summary = buildShiftSummary({
    reportId: r.id,
    userName: r.user?.name || r.user?.username || 'Cajero',
    startDate: r.startDate,
    endDate: r.endDate,
    totalSales: r.totalSales,
    totalAmount: r.totalAmount,
    totalRefunds: r.totalRefunds,
    refundAmount: r.refundAmount,
    totalTax: r.totalTax,
    netAmount: r.netAmount,
    openingAmount: r.openingAmount,
    cashDelivered: r.cashDelivered,
    cashLeft: r.cashLeft,
    byPaymentMethod: r.byPaymentMethod,
    details: r.details,
  });

  return {
    reportId: r.id,
    userName: r.user?.name || r.user?.username || 'Cajero',
    summary,
    sentChannels: r.sentChannels || '',
    sentAt: r.sentAt,
  };
}

export async function sendShiftSummaryEmail(
  reportId: number,
  opts?: { force?: boolean }
): Promise<ShiftSummarySendResult> {
  const loaded = await loadShiftSummary(reportId);
  if (!loaded) return { ok: false, error: 'Corte no encontrado' };

  const channels = loaded.sentChannels.split(',').map((c) => c.trim()).filter(Boolean);
  if (channels.includes('email') && !opts?.force) {
    return { ok: false, alreadySent: true, error: 'Este corte ya se envió por correo', channels: loaded.sentChannels };
  }

  const cfg = await getEmailReportConfig();
  if (!cfg.to || !cfg.smtpUser || !cfg.smtpPass) {
    return { ok: false, error: 'Falta configurar SMTP y el destinatario (Reportes → correo)' };
  }

  try {
    const transporter = await createTransporter(cfg);
    const info = await transporter.sendMail({
      from: `"POS System" <${cfg.smtpUser}>`,
      to: cfg.to.split(',').map((s) => s.trim()).filter(Boolean),
      subject: `🧾 ${loaded.summary.title}`,
      html: loaded.summary.html,
      attachments: [
        {
          filename: `corte-turno-${loaded.reportId}.csv`,
          content: loaded.summary.csv,
          contentType: 'text/csv',
        },
      ],
    });

    const nextChannels = [...new Set([...channels, 'email'])].join(',');
    await prisma.shiftReport.update({
      where: { id: reportId },
      data: { sentChannels: nextChannels, sentAt: new Date() },
    });

    return { ok: true, sent: info.accepted?.length ?? 0, channels: nextChannels };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Error al enviar el correo' };
  }
}
