import { Router } from 'express';
import { prisma } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { generateQrDataUrl } from '../utils/qrcode.js';
import { startOfBarNight } from '../utils/venueClock.js';
import { isGuest } from '../services/patron.js';
import { awardPrizes, redeemClaim } from '../services/prizes.js';

export const walletRouter = Router();

// 3.1 Digital Wallet — earned discount QR codes and badges for the logged-in patron.
walletRouter.get('/', requireAuth, async (req, res) => {
  const redemptions = await prisma.rewardRedemption.findMany({
    where: { userId: req.auth!.userId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  const withQr = await Promise.all(
    redemptions.map(async (r) => ({ ...r, qrImageDataUrl: await generateQrDataUrl(r.qrCode) })),
  );
  return res.json(withQr);
});

// Venue prizes: progress towards the next one and the earned QR codes. Reading it
// also issues anything already earned, e.g. a second night's beer.
walletRouter.get('/prizes', requireAuth, async (req, res) => {
  const userId = req.auth!.userId;
  let venueId = typeof req.query.venueId === 'string' ? req.query.venueId : undefined;
  if (!venueId) {
    const last = await prisma.attendance.findFirst({
      where: { userId, visitDate: { gte: startOfBarNight() } },
      orderBy: { visitDate: 'desc' },
      select: { table: { select: { venueId: true } } },
    });
    venueId = last?.table.venueId;
  }
  const progress = venueId ? await awardPrizes(userId, venueId) : [];

  const [user, claims] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { email: true, phone: true } }),
    prisma.prizeClaim.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: 'desc' } }),
  ]);
  return res.json({
    needsAccount: !user || isGuest(user),
    progress,
    claims: await Promise.all(
      claims.map(async (c) => ({
        id: c.id,
        prizeName: c.prizeName,
        qrCode: c.qrCode,
        redeemedAt: c.redeemedAt,
        createdAt: c.createdAt,
        qrImageDataUrl: await generateQrDataUrl(c.qrCode),
      })),
    ),
  });
});

const staffOnly = [requireAuth, requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN')];

/** A prize claim by its code, only for staff of the venue that offers it. */
async function findClaim(qrCode: string, auth: { role: string; venueId: string | null }) {
  const claim = await prisma.prizeClaim.findUnique({
    where: { qrCode },
    include: { user: { select: { displayName: true } }, rule: { select: { venueId: true } } },
  });
  if (!claim || claim.deletedAt || (auth.role !== 'SUPER_ADMIN' && claim.rule.venueId !== auth.venueId)) return null;
  return {
    kind: 'prize' as const,
    id: claim.id,
    qrCode: claim.qrCode,
    prizeName: claim.prizeName,
    redeemedAt: claim.redeemedAt,
    user: claim.user,
  };
}

// 3.5 Bartender-facing lookup — scan/enter the QR to see what to hand over (a
// prize) or the tier and POS discount to apply, before marking it redeemed.
walletRouter.get('/verify/:qrCode', ...staffOnly, async (req, res) => {
  const redemption = await prisma.rewardRedemption.findUnique({
    where: { qrCode: req.params.qrCode },
    include: { user: { select: { displayName: true } } },
  });
  if (redemption && !redemption.deletedAt) return res.json({ kind: 'discount', ...redemption });
  const claim = await findClaim(req.params.qrCode, req.auth!);
  return claim ? res.json(claim) : res.status(404).json({ error: 'Código no encontrado' });
});

// 3.5 QR Redemption — marks a code as used. Only one of two simultaneous taps wins.
walletRouter.post('/redeem/:qrCode', ...staffOnly, async (req, res) => {
  const { qrCode } = req.params;
  const discount = await prisma.rewardRedemption.findUnique({ where: { qrCode } });
  if (discount) {
    if (discount.deletedAt) return res.status(404).json({ error: 'Código no encontrado' });
    const { count } = await prisma.rewardRedemption.updateMany({
      where: { qrCode, redeemedAt: null, deletedAt: null },
      data: { redeemedAt: new Date() },
    });
    const now = await prisma.rewardRedemption.findUniqueOrThrow({
      where: { qrCode },
      include: { user: { select: { displayName: true } } },
    });
    if (!count) return res.status(409).json({ error: 'Already redeemed', redeemedAt: now.redeemedAt });
    return res.json({ kind: 'discount', ...now });
  }

  const claim = await findClaim(qrCode, req.auth!);
  if (!claim) return res.status(404).json({ error: 'Código no encontrado' });
  const result = await redeemClaim(claim.id, req.auth!.userId);
  if (result === 'deleted') return res.status(404).json({ error: 'Código no encontrado' });
  if (result === 'used') return res.status(409).json({ error: 'Este premio ya se canjeó' });
  if (result === 'nightly-limit') return res.status(409).json({ error: 'Ya canjeó este premio hoy — vuelve otra noche' });
  return res.json(await findClaim(qrCode, req.auth!));
});

const LIST_LIMIT = 200;
const WHO = { select: { displayName: true } } as const;

/** Every canje of a venue (prizes and discounts), newest first, deleted ones included. */
walletRouter.get('/venue/:venueId/canjes', ...staffOnly, async (req, res) => {
  const { venueId } = req.params;
  if (req.auth!.role !== 'SUPER_ADMIN' && req.auth!.venueId !== venueId) {
    return res.status(403).json({ error: 'Esa sede no es la tuya' });
  }
  const userId = typeof req.query.userId === 'string' ? req.query.userId : undefined;
  const page = { include: { user: WHO }, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT } as const;
  const [claims, discounts] = await Promise.all([
    prisma.prizeClaim.findMany({ where: { userId, rule: { venueId } }, ...page }),
    prisma.rewardRedemption.findMany({ where: { userId, score: { queueEntry: { venueId } } }, ...page }),
  ]);

  const rows = [
    ...claims.map((c) => ({ ...c, kind: 'prize' as const, label: c.prizeName, spent: c.spent })),
    ...discounts.map((d) => ({ ...d, kind: 'discount' as const, label: `Descuento ${d.discountPercent}%`, spent: null })),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, LIST_LIMIT);

  const staffIds = [...new Set(rows.flatMap((r) => (r.deletedById ? [r.deletedById] : [])))];
  const staff = await prisma.user.findMany({
    where: { id: { in: staffIds } },
    select: { id: true, displayName: true, email: true },
  });
  const staffName = new Map(staff.map((s) => [s.id, s.displayName ?? s.email]));
  const goals = new Map(
    (await prisma.prizeRule.findMany({ where: { venueId }, select: { id: true, goalType: true } })).map((r) => [r.id, r.goalType]),
  );

  return res.json(
    rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      label: r.label,
      customer: r.user.displayName,
      spent: r.spent,
      unit: r.kind === 'prize' ? goals.get(r.ruleId) : null,
      createdAt: r.createdAt,
      redeemedAt: r.redeemedAt,
      deletedAt: r.deletedAt,
      deletedBy: r.deletedById ? (staffName.get(r.deletedById) ?? 'Personal') : null,
    })),
  );
});

/**
 * Deletes a canje of the staff's own venue. The row stays, stamped with who and
 * when; the stamp is written only while empty, so a second tap changes nothing.
 */
walletRouter.delete('/canjes/:kind/:id', ...staffOnly, async (req, res) => {
  const { kind, id } = req.params;
  if (kind !== 'prize' && kind !== 'discount') return res.status(404).json({ error: 'Canje no encontrado' });

  const venueId =
    kind === 'prize'
      ? (await prisma.prizeClaim.findUnique({ where: { id }, select: { rule: { select: { venueId: true } } } }))?.rule.venueId
      : (
          await prisma.rewardRedemption.findUnique({
            where: { id },
            select: { score: { select: { queueEntry: { select: { venueId: true } } } } },
          })
        )?.score?.queueEntry.venueId;
  if (!venueId || (req.auth!.role !== 'SUPER_ADMIN' && req.auth!.venueId !== venueId)) {
    return res.status(404).json({ error: 'Canje no encontrado' });
  }

  const stamp = { where: { id, deletedAt: null }, data: { deletedAt: new Date(), deletedById: req.auth!.userId } };
  const { count } =
    kind === 'prize' ? await prisma.prizeClaim.updateMany(stamp) : await prisma.rewardRedemption.updateMany(stamp);
  if (!count) return res.status(409).json({ error: 'Este canje ya estaba borrado' });
  return res.status(204).end();
});
