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
    where: { userId: req.auth!.userId },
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
    prisma.prizeClaim.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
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
  if (!claim || (auth.role !== 'SUPER_ADMIN' && claim.rule.venueId !== auth.venueId)) return null;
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
  if (redemption) return res.json({ kind: 'discount', ...redemption });
  const claim = await findClaim(req.params.qrCode, req.auth!);
  return claim ? res.json(claim) : res.status(404).json({ error: 'Código no encontrado' });
});

// 3.5 QR Redemption — marks a code as used. Only one of two simultaneous taps wins.
walletRouter.post('/redeem/:qrCode', ...staffOnly, async (req, res) => {
  const { qrCode } = req.params;
  const discount = await prisma.rewardRedemption.findUnique({ where: { qrCode } });
  if (discount) {
    const { count } = await prisma.rewardRedemption.updateMany({
      where: { qrCode, redeemedAt: null },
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
  if (result === 'used') return res.status(409).json({ error: 'Este premio ya se canjeó' });
  if (result === 'nightly-limit') return res.status(409).json({ error: 'Ya canjeó este premio hoy — vuelve otra noche' });
  return res.json(await findClaim(qrCode, req.auth!));
});
