// Materialización y lectura de ocurrencias recurrentes (DISENO-MEJORAS-13 §3).
// La regla vive en CalendarEvent; las fechas concretas se crean bajo demanda
// al pedir un rango (vista del mes) o al buscar recordatorios vencidos.
import { prisma } from '@/lib/db';
import { generateOccurrences, type RecurrenceKind } from './calendar-recurrence';

const DAY = 86_400_000;

export async function ensureOccurrences(from: Date, to: Date): Promise<number> {
  const events = await prisma.calendarEvent.findMany({
    where: { recurrenceKind: { not: 'none' } },
    select: {
      id: true,
      date: true,
      recurrenceKind: true,
      recurrenceInterval: true,
      recurrenceWeekday: true,
      recurrenceDayOfMonth: true,
      recurrenceUntil: true,
    },
  });
  let created = 0;
  for (const e of events) {
    const dates = generateOccurrences(
      {
        date: e.date,
        kind: (e.recurrenceKind || 'none') as RecurrenceKind,
        interval: e.recurrenceInterval,
        weekday: e.recurrenceWeekday,
        dayOfMonth: e.recurrenceDayOfMonth,
        until: e.recurrenceUntil,
      },
      from,
      to
    );
    if (dates.length === 0) continue;
    const existing = await prisma.calendarOccurrence.findMany({
      where: { eventId: e.id, originalScheduledAt: { in: dates } },
      select: { originalScheduledAt: true },
    });
    const have = new Set(existing.map((o) => o.originalScheduledAt.getTime()));
    const fresh = dates.filter((d) => !have.has(d.getTime()));
    if (fresh.length === 0) continue;
    await prisma.calendarOccurrence.createMany({
      data: fresh.map((d) => ({ eventId: e.id, scheduledAt: d, originalScheduledAt: d })),
    });
    created += fresh.length;
  }
  return created;
}

export interface OccurrenceWithEvent {
  id: number;
  eventId: number;
  scheduledAt: Date;
  originalScheduledAt: Date;
  status: string;
  completedAt: Date | null;
  event: {
    id: number;
    title: string;
    description: string;
    type: string;
    assignedToId: number | null;
    createdById: number;
    notifyUntilDone: boolean;
    notifyChannels: string;
  };
}

export async function listOccurrences(from: Date, to: Date): Promise<OccurrenceWithEvent[]> {
  await ensureOccurrences(from, to);
  return prisma.calendarOccurrence.findMany({
    where: { scheduledAt: { gte: from, lte: to } },
    orderBy: { scheduledAt: 'asc' },
    select: {
      id: true,
      eventId: true,
      scheduledAt: true,
      originalScheduledAt: true,
      status: true,
      completedAt: true,
      event: {
        select: {
          id: true,
          title: true,
          description: true,
          type: true,
          assignedToId: true,
          createdById: true,
          notifyUntilDone: true,
          notifyChannels: true,
        },
      },
    },
  });
}

/**
 * Recordatorios que deben verse en la esquina: pendientes, con la hora ya
 * cumplida y dentro de la ventana de insistencia (3 días por defecto).
 */
export async function dueReminders(userId: number, now: Date = new Date(), maxDays = 3): Promise<OccurrenceWithEvent[]> {
  const from = new Date(now.getTime() - maxDays * DAY);
  await ensureOccurrences(from, now);
  const rows = await prisma.calendarOccurrence.findMany({
    where: {
      status: 'pending',
      scheduledAt: { gte: from, lte: now },
      event: { notifyUntilDone: true, type: 'reminder' },
    },
    orderBy: { scheduledAt: 'asc' },
    take: 30,
    select: {
      id: true,
      eventId: true,
      scheduledAt: true,
      originalScheduledAt: true,
      status: true,
      completedAt: true,
      event: {
        select: {
          id: true,
          title: true,
          description: true,
          type: true,
          assignedToId: true,
          createdById: true,
          notifyUntilDone: true,
          notifyChannels: true,
        },
      },
    },
  });
  // Solo el responsable (o el creador si no hay responsable) ve el recordatorio.
  return rows.filter((r) => {
    if (r.event.assignedToId !== null) return r.event.assignedToId === userId;
    return r.event.createdById === userId;
  });
}
