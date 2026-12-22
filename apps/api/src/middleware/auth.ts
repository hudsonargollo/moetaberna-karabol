import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@karaokebo/shared';
import { env } from '../config/env.js';

export interface AuthPayload {
  userId: string;
  role: Role;
  venueId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthPayload;
    }
  }
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'] });
}

/**
 * A venue's own screen has no staff login, so the board cannot carry a normal
 * token. This one is handed out with the public board payload and is bound to a
 * single venue: it unlocks that board's own two calls and nothing else.
 */
export function signBoardToken(venueId: string): string {
  return jwt.sign({ kind: 'board', boardFor: venueId }, env.jwtSecret, { expiresIn: '12h' });
}

/** The venue a board token was minted for, or null when it is not one. */
export function readBoardToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret) as { kind?: string; boardFor?: string };
    return payload.kind === 'board' && payload.boardFor ? payload.boardFor : null;
  } catch {
    return null;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing bearer token' });
  }
  try {
    const token = header.slice('Bearer '.length);
    req.auth = jwt.verify(token, env.jwtSecret) as AuthPayload;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/** Populates req.auth when a valid bearer token is present; otherwise continues anonymously. */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      req.auth = jwt.verify(header.slice('Bearer '.length), env.jwtSecret) as AuthPayload;
    } catch {
      // ignore invalid token on optional routes
    }
  }
  return next();
}

/** RBAC gate — routes the request based on the roles allowed for that endpoint. */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return res.status(403).json({ error: 'Insufficient role' });
    }
    return next();
  };
}
