import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { tenantMiddleware, withTenantScope } from '../middleware/tenant.js';
import { barNight } from '../utils/venueClock.js';

// The public website's own content: one promo for Friday, one for Saturday and a
// photo gallery. Staff manage it from the panel's Web tab; the home page reads it
// without signing in.

export const siteRouter = Router();

const MAX_PHOTOS = 24;

const staffScope: RequestHandler[] = [
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN'),
  tenantMiddleware,
  withTenantScope,
];

const picture = z
  .string()
  .max(2_000_000)
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Sube una imagen JPG, PNG o WebP');

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'La fecha no existe');

const promoSchema = z.object({
  title: z.string().trim().min(1, 'Falta el nombre del show').max(80),
  detail: z.string().trim().max(200).nullish(),
  eventDate: date.nullish(),
  // Left out: the poster stays as it was. null: it is removed.
  imageUrl: picture.nullish(),
});

const photoSchema = z.object({
  title: z.string().trim().max(80).nullish(),
  imageUrl: picture,
});

const invalid = (error: z.ZodError) => ({ error: error.issues[0]?.message ?? 'Datos no válidos' });

/** The row without its picture: the address to fetch it from instead. */
function publicItem(item: {
  id: string;
  venueId: string;
  day: number | null;
  title: string | null;
  detail: string | null;
  eventDate: string | null;
  imageUrl: string | null;
  updatedAt: Date;
}) {
  return {
    id: item.id,
    day: item.day,
    title: item.title,
    detail: item.detail,
    eventDate: item.eventDate,
    image: item.imageUrl ? `/site/${item.venueId}/${item.id}/image?v=${item.updatedAt.getTime()}` : null,
  };
}

async function content(venueId: string) {
  const items = await prisma.siteItem.findMany({ where: { venueId }, orderBy: { createdAt: 'desc' } });
  return {
    promos: items.filter((i) => i.kind === 'PROMO').map(publicItem),
    photos: items.filter((i) => i.kind === 'PHOTO').map(publicItem),
  };
}

// --- public ---

siteRouter.get('/:venue', async (req, res) => {
  const venue = await prisma.venue.findFirst({
    where: { OR: [{ id: req.params.venue }, { slug: req.params.venue }] },
    select: { id: true },
  });
  if (!venue) return res.status(404).json({ error: 'Tenant not found' });
  const { promos, photos } = await content(venue.id);
  const tonight = barNight().key;
  res.setHeader('Cache-Control', 'no-cache');
  // A show that already happened is not advertised.
  return res.json({ promos: promos.filter((p) => !p.eventDate || p.eventDate >= tonight), photos });
});

siteRouter.get('/:venueId/:id/image', async (req, res) => {
  const item = await prisma.siteItem.findUnique({ where: { id: req.params.id } });
  if (!item || item.venueId !== req.params.venueId) return res.status(404).end();
  const data = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s.exec(item.imageUrl ?? '');
  if (!data) return res.status(404).end();
  // The address carries the version, so the bytes behind it never change.
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.type(data[1]).send(Buffer.from(data[2], 'base64'));
});

// --- staff ---

// Everything, past shows included, so they can be edited.
siteRouter.get('/:tenantId/manage', ...staffScope, async (req, res) => res.json(await content(req.tenantId!)));

siteRouter.put('/:tenantId/promo/:day', ...staffScope, async (req, res) => {
  const day = Number(req.params.day);
  if (day !== 5 && day !== 6) return res.status(400).json({ error: 'Solo viernes (5) o sábado (6)' });
  const body = promoSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json(invalid(body.error));
  const { title, detail, eventDate, imageUrl } = body.data;
  const venueId = req.tenantId!;
  const fields = { title, detail: detail || null, eventDate: eventDate || null, imageUrl };
  const item = await prisma.siteItem.upsert({
    where: { venueId_day: { venueId, day } },
    create: { venueId, day, kind: 'PROMO', ...fields },
    update: fields,
  });
  return res.json(publicItem(item));
});

siteRouter.post('/:tenantId/photos', ...staffScope, async (req, res) => {
  const body = photoSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json(invalid(body.error));
  const venueId = req.tenantId!;
  if ((await prisma.siteItem.count({ where: { venueId, kind: 'PHOTO' } })) >= MAX_PHOTOS) {
    return res.status(409).json({ error: `Máximo ${MAX_PHOTOS} fotos. Borra una para subir otra.` });
  }
  const item = await prisma.siteItem.create({
    data: { venueId, kind: 'PHOTO', title: body.data.title || null, imageUrl: body.data.imageUrl },
  });
  return res.status(201).json(publicItem(item));
});

siteRouter.delete('/:tenantId/items/:id', ...staffScope, async (req, res) => {
  const { count } = await prisma.siteItem.deleteMany({ where: { id: req.params.id, venueId: req.tenantId! } });
  return count ? res.status(204).end() : res.status(404).json({ error: 'No existe' });
});
