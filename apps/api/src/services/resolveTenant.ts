import { prisma } from '../config/db.js';

// Bridges a URL-string tenant to a real Venue row. All other routes resolve
// tenantId via req.tenantId (set by tenantMiddleware), which is the
// authoritative caller-supplied tenant id as stored on the JWT. Kept here for
// potential caching in the future; the query is intentionally lightweight
// (unique index on slug, PK lookup on id).
export async function resolveTenant(tenantId: string) {
  return prisma.venue.findUnique({ where: { id: tenantId } });
}
