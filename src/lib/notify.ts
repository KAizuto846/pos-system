// Fachada única de notificaciones (DISENO-MEJORAS-13 §0.2 / §5.4).
//
// Regla de oro: el envío NUNCA condiciona el flujo de negocio. Si un canal no
// está configurado o falla, se reporta "skipped"/"failed" y la venta, el cierre
// o la consulta siguen su curso.
//
// Canales:
//   inapp    → SSE "notify" (campana/banner del POS); siempre disponible.
//   email    → se conecta en la Fase 3 reutilizando sendOrderEmail/sendShiftReportEmail.
//   whatsapp → se conecta en la Fase 3 con el puente Baileys.
import { prisma } from '@/lib/prisma';
import { broadcast } from '@/lib/broadcast';
import { getWhatsAppConfig, parsePhones } from '@/lib/whatsapp/config';
import { bridgeSend } from '@/lib/whatsapp/bridge';

/** Texto legible del aviso según el evento (§5.4). */
export function formatNotifyText(event: string, payload: Record<string, unknown>): string {
 const money = (n: unknown) => '$' + (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
 if (event === 'order.created') {
 return `🧾 Pedido #${payload.orderId ?? '?'} — ${payload.supplier ?? 'proveedor'}\n${payload.items ?? 0} producto(s) · total ${money(payload.total)}${payload.emailNote ? `\n${payload.emailNote}` : ''}`;
 }
 if (event === 'shift.closed') {
 return `🔒 Corte de turno — ${payload.userName ?? 'caja'}\nVentas: ${payload.sales ?? 0} · total ${money(payload.total)}${payload.difference != null ? ` · diferencia en caja ${money(payload.difference)}` : ''}`;
 }
 return `🔔 ${event}\n${JSON.stringify(payload).slice(0, 800)}`;
}

export type NotifyChannel = 'inapp' | 'email' | 'whatsapp';

export interface NotifyChannelResult {
  channel: NotifyChannel;
  status: 'sent' | 'skipped' | 'failed';
  reason?: string;
}

export interface NotifyResult {
  event: string;
  channels: NotifyChannelResult[];
}

export interface NotifyOptions {
  /** Canales explícitos; si se omite se leen de NotificationRule. */
  channels?: NotifyChannel[];
  /** Fuerza un destinatario (correo o teléfono) sobre la regla. */
  target?: string;
}

function isChannel(value: string): value is NotifyChannel {
  return value === 'inapp' || value === 'email' || value === 'whatsapp';
}

/** Canales configurados para el evento; si no hay reglas, solo inapp. */
async function resolveChannels(event: string, opts: NotifyOptions): Promise<{ channel: NotifyChannel; target: string }[]> {
  if (opts.channels && opts.channels.length > 0) {
    return opts.channels.map((channel) => ({ channel, target: opts.target ?? '' }));
  }
  try {
    const rules = await prisma.notificationRule.findMany({ where: { event, active: true } });
    if (rules.length > 0) {
      return rules.map((r) => ({ channel: (isChannel(r.channel) ? r.channel : 'inapp'), target: opts.target ?? r.target ?? '' }));
    }
  } catch (e) {
    console.error('[notify] no se pudieron leer las reglas:', e instanceof Error ? e.message : e);
  }
  return [{ channel: 'inapp', target: opts.target ?? '' }];
}

/**
 * Notifica un evento de dominio. Nunca lanza.
 *
 * @param event   Nombre del evento de dominio ("shift.closed", "order.created"...).
 * @param payload Datos para el mensaje; viajan tal cual al SSE.
 */
export async function notify(
  event: string,
  payload: Record<string, unknown> = {},
  opts: NotifyOptions = {}
): Promise<NotifyResult> {
  const resolved = await resolveChannels(event, opts);
  const results: NotifyChannelResult[] = [];

  for (const { channel, target } of resolved) {
    try {
      if (channel === 'inapp') {
      broadcast('notify', { event, payload, at: new Date().toISOString() });
      results.push({ channel, status: 'sent' });
      continue;
      }
      if (channel === 'whatsapp') {
      // §5.4: se envía por el puente si hay destinatario (regla o allowlist).
      // Nunca bloquea: si el puente no está, queda 'skipped' con el motivo.
      const cfg = await getWhatsAppConfig();
      if (!cfg.enabled) {
      results.push({ channel, status: 'skipped', reason: 'Canal WhatsApp desactivado' });
      continue;
      }
      const phones = target ? parsePhones(target) : parsePhones(cfg.allowedPhones);
      if (phones.length === 0) {
      results.push({ channel, status: 'skipped', reason: 'Sin destinatario de WhatsApp' });
      continue;
      }
      const text = formatNotifyText(event, payload);
      let sent = 0;
      let lastError = '';
      for (const phone of phones) {
      const r = await bridgeSend(phone, text);
      if (r.ok) sent++;
      else {
      lastError = r.error || 'puente no disponible';
      // Puente caído: el aviso se guarda y se reintenta hasta 24 h (§5.4).
      const { enqueueNotification } = await import('@/lib/notify-queue');
      await enqueueNotification(event, phone, text);
      }
      }
      results.push(
      sent > 0
      ? { channel, status: 'sent', ...(lastError ? { reason: `Enviado a ${sent}/${phones.length}; ${lastError}` } : {}) }
      : { channel, status: 'skipped', reason: lastError || 'Puente de WhatsApp no disponible' }
      );
      continue;
      }
      // email: se reutiliza el envío de cada flujo (sendOrderEmail / sendShiftReportEmail);
      // aquí solo se reporta que no hay un remitente genérico configurado.
      results.push({ channel, status: 'skipped', reason: 'Canal de correo lo envía el flujo que originó el evento' });
      void target;
    } catch (e) {
      results.push({ channel, status: 'failed', reason: e instanceof Error ? e.message : 'Error al notificar' });
    }
  }

  return { event, channels: results };
}
