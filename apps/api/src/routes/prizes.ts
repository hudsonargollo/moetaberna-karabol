import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { DEFAULT_TIER_DISCOUNT_PERCENT, type RewardTier } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

// The venue's side of prizes: the rules and what songs and votes are worth.
export const prizesRouter = Router();

const staff = [requireAuth, requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN')];
const admin = [requireAuth, requireRole('VENUE_ADMIN', 'SUPER_ADMIN')];

function ownVenue(req: Request, res: Response, venueId: string): boolean {
  if (req.auth!.role === 'SUPER_ADMIN' || req.auth!.venueId === venueId) return true;
  res.status(403).json({ error: 'Esa sede no es la tuya' });
  return false;
}

const SETTINGS = { pointsPerSong: true, pointsPerVote: true, prizeMinSongSeconds: true } as const;

// The discounts a well-voted song earns on its own, one per tier. 0% means deleted.
const TIERS = {
  GOLD: { percent: 'goldDiscountPercent', threshold: 'goldThreshold' },
  SILVER: { percent: 'silverDiscountPercent', threshold: 'silverThreshold' },
  BRONZE: { percent: 'bronzeDiscountPercent', threshold: 'bronzeThreshold' },
} as const;
const DISCOUNTS = {
  goldThreshold: true, goldDiscountPercent: true,
  silverThreshold: true, silverDiscountPercent: true,
  bronzeThreshold: true, bronzeDiscountPercent: true,
} as const;

prizesRouter.get('/venue/:venueId', ...staff, async (req, res) => {
  const { venueId } = req.params;
  if (!ownVenue(req, res, venueId)) return;
  const [settings, rules, tiers] = await Promise.all([
    prisma.venue.findUnique({ where: { id: venueId }, select: SETTINGS }),
    prisma.prizeRule.findMany({ where: { venueId, deletedAt: null }, orderBy: { createdAt: 'asc' } }),
    prisma.venue.findUnique({ where: { id: venueId }, select: DISCOUNTS }),
  ]);
  if (!settings || !tiers) return res.status(404).json({ error: 'Sede no encontrada' });
  const discounts = (Object.keys(TIERS) as RewardTier[]).map((tier) => ({
    tier,
    percent: tiers[TIERS[tier].percent],
    minScore: tiers[TIERS[tier].threshold],
  }));
  return res.json({ settings, rules, discounts });
});

const ruleSchema = z.object({
  name: z.string().trim().min(1).max(60),
  goalType: z.enum(['SONGS', 'POINTS']),
  goalValue: z.number().int().min(1).max(100_000),
  nightlyLimit: z.number().int().min(1).max(20),
  active: z.boolean().default(true),
});

prizesRouter.post('/venue/:venueId/rules', ...admin, async (req, res) => {
  const { venueId } = req.params;
  if (!ownVenue(req, res, venueId)) return;
  const parsed = ruleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Revisa el nombre, la meta y el límite' });
  return res.status(201).json(await prisma.prizeRule.create({ data: { ...parsed.data, venueId } }));
});

// The goal's unit stays as created: songs already spent cannot be read as points.
const ruleChangeSchema = ruleSchema.omit({ goalType: true, active: true }).partial().extend({ active: z.boolean().optional() });

prizesRouter.patch('/rules/:ruleId', ...admin, async (req, res) => {
  const rule = await prisma.prizeRule.findUnique({ where: { id: req.params.ruleId } });
  if (!rule || rule.deletedAt) return res.status(404).json({ error: 'Premio no encontrado' });
  if (!ownVenue(req, res, rule.venueId)) return;
  const parsed = ruleChangeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Revisa el nombre, la meta y el límite' });
  return res.json(await prisma.prizeRule.update({ where: { id: rule.id }, data: parsed.data }));
});

// Claims already issued point at the rule, so it is stamped and switched off, never removed.
prizesRouter.delete('/rules/:ruleId', ...admin, async (req, res) => {
  const rule = await prisma.prizeRule.findUnique({ where: { id: req.params.ruleId } });
  if (!rule) return res.status(404).json({ error: 'Premio no encontrado' });
  if (!ownVenue(req, res, rule.venueId)) return;
  const { count } = await prisma.prizeRule.updateMany({
    where: { id: rule.id, deletedAt: null },
    data: { active: false, deletedAt: new Date(), deletedById: req.auth!.userId },
  });
  if (!count) return res.status(409).json({ error: 'Este premio ya estaba borrado' });
  return res.status(204).end();
});

// Delete (or offer again, at the house default) one singing discount. Codes already issued keep their percent.
prizesRouter.patch('/venue/:venueId/discounts/:tier', ...admin, async (req, res) => {
  const { venueId, tier } = req.params;
  if (!ownVenue(req, res, venueId)) return;
  const parsed = z.object({ offered: z.boolean() }).safeParse(req.body);
  if (!parsed.success || !Object.hasOwn(TIERS, tier)) return res.status(404).json({ error: 'Descuento no encontrado' });
  const key = TIERS[tier as RewardTier].percent;
  await prisma.venue.update({
    where: { id: venueId },
    data: { [key]: parsed.data.offered ? DEFAULT_TIER_DISCOUNT_PERCENT[tier as RewardTier] : 0 },
  });
  return res.status(204).end();
});

const settingsSchema = z.object({
  pointsPerSong: z.number().int().min(0).max(1000),
  pointsPerVote: z.number().int().min(0).max(1000),
  prizeMinSongSeconds: z.number().int().min(0).max(600),
});

prizesRouter.patch('/venue/:venueId/settings', ...admin, async (req, res) => {
  const { venueId } = req.params;
  if (!ownVenue(req, res, venueId)) return;
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Usa números enteros, sin negativos' });
  return res.json(await prisma.venue.update({ where: { id: venueId }, data: parsed.data, select: SETTINGS }));
});
