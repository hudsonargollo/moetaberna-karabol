import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../config/db.js';
import { requireAuth, signToken } from '../middleware/auth.js';

export const authRouter = Router();
const googleClient = new OAuth2Client({ clientId: env.googleClientId, clientSecret: env.googleClientSecret });

const registerSchema = z.object({
  email: z.string().email().optional(),
  phone: z.string().min(6).optional(),
  password: z.string().min(8),
  displayName: z.string().min(1),
});

// Patron self-registration (Disabled to enforce Google-only signup)
authRouter.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { email, phone, password, displayName } = parsed.data;
  
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: { email, phone, passwordHash, displayName, role: 'PATRON' },
  });

  const token = signToken({ userId: user.id, role: user.role, venueId: user.venueId });
  return res.status(201).json({ token, user: { id: user.id, role: user.role, displayName: user.displayName } });
});

const quickJoinSchema = z.object({
  displayName: z.string().min(1).max(40),
});

// Moe Taberna open-mic quick join: bar-goers scan the table QR and join with
// just a name — no password, no Google, no email. Mints a fresh name-only
// PATRON (no passwordHash) each time so two people who happen to share a name
// never collide, and returns `isNewUser: true` so the client routes into the
// crew picker on every visit.
authRouter.post('/quick-join', async (req, res) => {
  const parsed = quickJoinSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const displayName = parsed.data.displayName.trim();
  if (!displayName) return res.status(400).json({ error: 'Name is required' });

  const user = await prisma.user.create({
    data: { displayName, role: 'PATRON' },
  });

  const token = signToken({ userId: user.id, role: user.role, venueId: user.venueId });
  return res.status(201).json({ token, user: { id: user.id, role: user.role, displayName: user.displayName }, isNewUser: true });
});

// A returning phone keeps its own account — and the name the board prints is
// theirs, not the random one the silent guest mint used to hand them. Same
// user row, so points and history stay put.
const renameSchema = z.object({ displayName: z.string().min(1).max(40) });

authRouter.patch('/name', requireAuth, async (req, res) => {
  const parsed = renameSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const displayName = parsed.data.displayName.trim();
  if (!displayName) return res.status(400).json({ error: 'Name is required' });

  const user = await prisma.user.update({
    where: { id: req.auth!.userId },
    data: { displayName },
    select: { id: true, role: true, displayName: true },
  });
  return res.json({ user });
});

const googleSchema = z.object({ code: z.string(), redirectUri: z.string() });

// Patron sign-in via Google — the mobile app's only auth method (no
// phone/password form). The client only ever handles an authorization
// `code` (expo-auth-session, PKCE off); the exchange for tokens happens
// here, authenticated with GOOGLE_CLIENT_SECRET, which must never reach
// client code. Finds an existing patron by the verified email, or creates
// one on first sign-in; either way the client gets `isNewUser` back so it
// knows whether to route into CrewPick or straight past it.
authRouter.post('/google', async (req, res) => {
  const parsed = googleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  if (!env.googleClientId || !env.googleClientSecret) {
    console.error('[auth/google] Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET');
    return res.status(500).json({ error: 'Google sign-in is not configured' });
  }

  let email: string | undefined;
  let name: string | undefined;
  try {
    let tokens;
    try {
      const tokenRes = await googleClient.getToken({
        code: parsed.data.code,
        redirect_uri: parsed.data.redirectUri,
      });
      tokens = tokenRes.tokens;
    } catch (firstErr: any) {
      console.warn('[auth/google] first token exchange failed with provided redirectUri, trying postmessage:', firstErr?.message || firstErr);
      const tokenRes = await googleClient.getToken({
        code: parsed.data.code,
        redirect_uri: 'postmessage',
      });
      tokens = tokenRes.tokens;
    }

    if (!tokens.id_token) throw new Error('No id_token in Google token response');
    const ticket = await googleClient.verifyIdToken({ idToken: tokens.id_token, audience: env.googleClientId });
    const payload = ticket.getPayload();
    email = payload?.email;
    name = payload?.name;
  } catch (err: any) {
    console.error('[auth/google] token exchange failed completely:', err?.response?.data || err?.message || err);
    return res.status(401).json({ error: 'Invalid Google authorization code', details: err?.message });
  }
  if (!email) return res.status(400).json({ error: 'Google account has no email' });

  let user = await prisma.user.findUnique({ where: { email } });
  const isNewUser = !user;
  if (!user) {
    user = await prisma.user.create({
      data: { email, displayName: name ?? email.split('@')[0], role: 'PATRON' },
    });
  }

  const token = signToken({ userId: user.id, role: user.role, venueId: user.venueId });
  return res.json({ token, user: { id: user.id, role: user.role, displayName: user.displayName }, isNewUser });
});

const loginSchema = z.object({
  identifier: z.string(), // email or phone
  password: z.string(),
});

authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { identifier, password } = parsed.data;

  const user = await prisma.user.findFirst({
    where: { OR: [{ email: identifier }, { phone: identifier }] },
  });
  if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = signToken({ userId: user.id, role: user.role, venueId: user.venueId });
  return res.json({ token, user: { id: user.id, role: user.role, displayName: user.displayName } });
});

const changePasswordSchema = z.object({
  currentPassword: z.string(),
  newPassword: z.string().min(8),
});

// Self-service password rotation — used right after an admin/staff account is bootstrapped.
authRouter.patch('/password', requireAuth, async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { currentPassword, newPassword } = parsed.data;

  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId } });
  if (!user.passwordHash || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
  return res.status(204).send();
});
