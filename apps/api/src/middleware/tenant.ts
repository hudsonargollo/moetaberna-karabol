import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/db.js';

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
 *      authoritative tenant for that request; the caller's own venue must
 *      match it or the request is rejected as cross-tenant.
 *   3. Routes without a tenant in the URL (e.g. POST /queue, where the tenant
 *      lives in the request body) → the caller's own venue. The route handler
 *      must still enforce that the caller may act on the resolved tenant.
 */
export async function tenantMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const { role, venueId } = req.auth ?? {};

  // Unauthenticated requests: no tenant to resolve.
  if (!role) {
    next();
    return;
  }

  const rawParam = req.params?.tenantId ?? req.params?.tenant ?? req.params?.id;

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

  // No tenant in the URL (route has no :tenantId, e.g. POST /queue):
  // Non-super-admins use their own venue (the JWT). SUPER_ADMIN's req.tenantId
  // is set to their own venue; the route handler first checks the role and, for
  // SUPER_ADMIN, resolves the target tenant itself from the request body.
  if (venueId === null) {
    res.status(403).json({ error: 'Restricted to a tenant' });
    return;
  }
  req.tenantId = venueId!;
  next();
  return;
}

/** Scopes a request to the caller's tenant. Run AFTER tenantMiddleware. */
export function withTenantScope(req: Request, res: Response, next: NextFunction): void {
  const { role, venueId } = req.auth!;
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

  // PATRON / VENUE_ADMIN / VENUE_STAFF: must act on their own venue.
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
