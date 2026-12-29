import { prisma } from '../config/db.js';
import { startOfBarNight } from '../utils/venueClock.js';

export const NO_TABLE_MESSAGE = 'Debes unirte a una mesa en este bar para poder votar';
export const NO_TABLE_QUEUE_MESSAGE = 'Elige tu mesa antes de pedir una canción';
export const NO_WHATSAPP_MESSAGE = 'Completa tu cuenta con tu WhatsApp para continuar';

/** An account (Google or email) is complete only with a WhatsApp. A guest has neither. */
export function missingWhatsapp(user: { email: string | null; whatsapp: string | null }): boolean {
  return !!user.email && !user.whatsapp;
}

/** A guest sings and votes, but ranking points and rewards belong to accounts. */
export function isGuest(user: { email: string | null; phone: string | null }): boolean {
  return !user.email && !user.phone;
}

/** Whether this person sat down at any table of the venue tonight. */
export async function isSeatedTonight(userId: string, venueId: string): Promise<boolean> {
  const row = await prisma.attendance.findFirst({
    where: { userId, visitDate: { gte: startOfBarNight() }, table: { venueId } },
    select: { id: true },
  });
  return !!row;
}
