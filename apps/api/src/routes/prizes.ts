import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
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

prizesRouter.get('/venue/:venueId', ...staff, async (req, res) => {
  const { venueId } = req.params;
  if (!ownVenue(req, res, venueId)) return;
  const [settings, rules] = await Promise.all([
    prisma.venue.findUnique({ where: { id: venueId }, select: SETTINGS }),
    prisma.prizeRule.findMany({ where: { venueId }, orderBy: { createdAt: 'asc' } }),
  ]);
  if (!settings) return res.status(404).json({ error: 'Sede no encontrada' });
  return res.json({ settings, rules });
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
  if (!rule) return res.status(404).json({ error: 'Premio no encontrado' });
  if (!ownVenue(req, res, rule.venueId)) return;
  const parsed = ruleChangeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Revisa el nombre, la meta y el límite' });
  return res.json(await prisma.prizeRule.update({ where: { id: rule.id }, data: parsed.data }));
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
