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
      // email / whatsapp: fuera de la Fase 0. Se reporta skipped con motivo
      // explícito para que la UI pueda mostrarlo ("falta configurar SMTP").
      results.push({
        channel,
        status: 'skipped',
        reason: channel === 'email' ? 'Canal de correo pendiente de configurar' : 'Puente de WhatsApp no disponible',
      });
      void target;
    } catch (e) {
      results.push({ channel, status: 'failed', reason: e instanceof Error ? e.message : 'Error al notificar' });
    }
  }

  return { event, channels: results };
}
