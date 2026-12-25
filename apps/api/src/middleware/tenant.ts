import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/db.js';
import { readBoardToken, requireAuth } from '../middleware/auth.js';

export interface AuthPayload {
  userId: string;
  role: string; // PATRON | VENUE_STAFF | VENUE_ADMIN | SUPER_ADMIN
  venueId: string | null; // null = unauthenticated (SUPER_ADMIN on some routes)
}

declare global {
  namespace Express {
    interface Request {
      /** Tenant the caller is acting as. Set by tenantMiddleware. */
      tenantId: string;
      /** Route param used by SUPER_ADMIN to target an explicit tenant. */
      routeTenant?: string;
      /** True when the caller authenticated as the venue's own screen. */
      boardScreen?: boolean;
    }
  }
}

const venueWhere = (identifier: string) => ({
  OR: [
    { id: identifier.trim() },
    { slug: identifier.trim() },
  ],
});

/**
 * Resolves the tenant for a request and attaches req.tenantId.
 *
 * Resolution order:
 *   1. SUPER_ADMIN on a tenant route → the explicitly-supplied tenant (looked
 *      up by id or slug from the route's tenant param).
 *   2. Authenticated non-super-admin on a route carrying a tenant in the URL
 *      param (e.g. /:tenantId, /:tenantId/board) → the URL-param tenant is the
 *      authoritative tenant for that request; a staff caller's own venue must
 *      match it, while a PATRON has no venue to match against.
 *   3. Routes without a tenant in the URL (e.g. POST /queue, where the tenant
 *      lives in the request body) → staff use their own venue from the JWT; a
 *      PATRON names the bar in the body, since a patron is never bound to one.
 *      The route handler still validates the venue and the table inside it.
 */
export async function tenantMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const { role, venueId } = req.auth ?? {};
  const rawParam = req.params?.tenantId ?? req.params?.tenant ?? req.params?.id;

  // Unauthenticated requests: the URL param still names the bar, resolved the
  // same way an authed PATRON's would be — the public queue list is one of the
  // guest routes that ride through here.
  if (!role) {
    if (rawParam) {
      const venue = await prisma.venue.findFirst({ where: venueWhere(rawParam), select: { id: true } });
      if (!venue) {
        res.status(404).json({ error: 'Tenant not found' });
        return;
      }
      req.tenantId = venue.id;
    }
    next();
    return;
  }

  // SUPER_ADMIN: explicit tenant from the route param.
  if (role === 'SUPER_ADMIN') {
    if (!rawParam) {
      res.status(400).json({ error: 'Missing tenant' });
      return;
    }
    const venue = await prisma.venue.findFirst({ where: venueWhere(rawParam), select: { id: true } });
    if (!venue) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    req.routeTenant = venue.id;
    req.tenantId = venue.id;
    next();
    return;
  }

  // Authenticated non-super-admin on a route carrying a tenant URL param:
  // the URL-param tenant is authoritative for this request.
  if (rawParam) {
    const venue = await prisma.venue.findFirst({ where: venueWhere(rawParam), select: { id: true } });
    if (!venue) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    req.tenantId = venue.id;
    next();
    return;
  }

  // No tenant in the URL (route has no :tenantId, e.g. POST /queue).
  // A PATRON is never bound to a venue in the JWT — this house is Moe Taberna and
  // the bar travels with the request, in the body, from the QR they scanned. Staff
  // keep their own venue as the only answer: letting a staff token name one would
  // turn every write into a cross-tenant one.
  if (role === 'PATRON') {
    const bodyVenue = typeof req.body?.venueId === 'string' ? req.body.venueId : '';
    if (!bodyVenue.trim()) {
      res.status(400).json({ error: 'Falta el bar — escanea el QR de tu mesa.' });
      return;
    }
    const venue = await prisma.venue.findFirst({ where: venueWhere(bodyVenue), select: { id: true } });
    if (!venue) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    req.tenantId = venue.id;
    next();
    return;
  }

  // SUPER_ADMIN's req.tenantId is set to their own venue; the route handler first
  // checks the role and, for SUPER_ADMIN, resolves the target tenant from the body.
  if (!venueId) {
    res.status(403).json({ error: 'Restricted to a tenant' });
    return;
  }
  req.tenantId = venueId;
  next();
  return;
}

/** Scopes a request to the caller's tenant. Run AFTER tenantMiddleware. */
export function withTenantScope(req: Request, res: Response, next: NextFunction): void {
  // A guest only ever reaches here on a public route whose tenant came from the
  // URL param above; there is no caller venue to compare against.
  if (!req.auth) {
    next();
    return;
  }
  const { role, venueId } = req.auth;
  const tenantId = req.tenantId;

  // SUPER_ADMIN: may act on any tenant they explicitly requested (req.routeTenant),
  // or their own pending tenant.
  if (role === 'SUPER_ADMIN') {
    if (tenantId && req.routeTenant && tenantId !== req.routeTenant) {
      res.status(403).json({ error: 'Requested tenant does not match authenticated tenant' });
      return;
    }
    next();
    return;
  }

  // PATRON: not bound to a venue, so the tenant resolved for this request is
  // their scope — the URL param on a /:tenantId route, or the body venue above.
  if (role === 'PATRON') {
    if (!tenantId) {
      res.status(403).json({ error: 'Restricted to a tenant' });
      return;
    }
    next();
    return;
  }

  // VENUE_ADMIN / VENUE_STAFF: must act on their own venue.
  if (!tenantId || venueId === null) {
    res.status(403).json({ error: 'Restricted to a tenant' });
    return;
  }
  if (tenantId !== venueId) {
    res.status(403).json({ error: 'Not your venue' });
    return;
  }
  next();
}

/**
 * Gate for the calls a venue's own screen has to make on its own — the board has
 * no staff login, so it presents the token that came with its public payload. The
 * token only ever unlocks the board it was minted for; every other caller falls
 * through the normal auth → tenant → scope chain.
 */
export async function requireBoardAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  const bearer = header?.startsWith('Bearer ')
    ? header.slice('Bearer '.length)
    : typeof req.query.token === 'string'
      ? req.query.token
      : '';
  const param = req.params?.tenantId;

  if (bearer && param) {
    const boardFor = readBoardToken(bearer);
    if (boardFor) {
      const venue = await prisma.venue.findFirst({ where: venueWhere(param), select: { id: true } });
      if (!venue || venue.id !== boardFor) {
        res.status(403).json({ error: 'Not this board' });
        return;
      }
      req.tenantId = venue.id;
      req.boardScreen = true;
      next();
      return;
    }
  }

  requireAuth(req, res, () => {
    tenantMiddleware(req, res, () => {
      withTenantScope(req, res, next);
    });
  });
}
