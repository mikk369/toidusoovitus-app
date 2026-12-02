/**
 * Mitmekasutaja paroolikaitse.
 *
 * Kasutajad luuakse CLI kaudu: npm run create-user -w @toidu/api -- <nimi> <parool>
 * Paroolid hoitakse scrypt-räsina User tabelis.
 */
import crypto from 'node:crypto';
import type express from 'express';
import { prisma } from '@toidu/db';

const COOKIE_NAME = 'toidu_session';
const SESSION_DAYS = 30;
const DEV_SECRET = 'dev-only-secret-mitte-kasutada-produktsioonis';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

const isProduction = (): boolean => process.env.NODE_ENV === 'production';

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (isProduction()) {
    throw new Error(
      'SESSION_SECRET puudub või on liiga lühike (vaja ≥16 märki). Genereeri: openssl rand -hex 32',
    );
  }
  return DEV_SECRET;
}

/* ------------------------------------------------------------------ parool */

/** Räsib parooli kujule `scrypt:<sool>:<räsi>`. */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyHashed(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split(':');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/** Dummy scrypt call to prevent timing oracle on nonexistent usernames. */
const DUMMY_HASH = 'scrypt:0000000000000000000000000000000000000000000000000000000000000000:0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

/**
 * Kontrollib kasutajanime ja parooli User tabelist.
 * Tagastab User.id või null.
 */
export async function checkCredentials(username: string, password: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user) {
    verifyHashed(password, DUMMY_HASH);
    return null;
  }
  if (!verifyHashed(password, user.passwordHash)) return null;
  return user.id;
}

/* ------------------------------------------------------------------ seanss */

const sign = (value: string): string =>
  crypto.createHmac('sha256', sessionSecret()).update(value).digest('hex');

function createToken(userId: string): string {
  const payload = `${Buffer.from(userId).toString('base64url')}.${Date.now() + SESSION_DAYS * 86_400_000}`;
  return `${payload}.${sign(payload)}`;
}

/** Tagastab userId, kui allkiri klapib ja seanss pole aegunud. */
function readToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userB64, expiresAt, mac] = parts;

  const actual = Buffer.from(mac);
  const expected = Buffer.from(sign(`${userB64}.${expiresAt}`));
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

  const expires = Number(expiresAt);
  if (!Number.isFinite(expires) || expires < Date.now()) return null;

  return Buffer.from(userB64, 'base64url').toString() || null;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const jar: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    jar[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return jar;
}

export function setSessionCookie(res: express.Response, userId: string): void {
  res.cookie(COOKIE_NAME, createToken(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction(),
    maxAge: SESSION_DAYS * 86_400_000,
    path: '/',
  });
}

export function clearSessionCookie(res: express.Response): void {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

export function sessionUser(req: express.Request): string | null {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  return token ? readToken(token) : null;
}

/* -------------------------------------------------------- piirang ja valve */

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map<string, { count: number; resetAt: number }>();

/** Lihtne mälusisene piirang, et paroolile ei saaks lõputult pakkuda. */
export function tooManyAttempts(ip: string): boolean {
  const entry = attempts.get(ip);
  return entry != null && entry.resetAt > Date.now() && entry.count >= MAX_ATTEMPTS;
}

export function recordFailure(ip: string): void {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export function clearFailures(ip: string): void {
  attempts.delete(ip);
}

/** Väravavaht: ilma kehtiva seansita edasi ei pääse. */
export const requireAuth: express.RequestHandler = (req, res, next) => {
  const userId = sessionUser(req);
  if (!userId) {
    res.status(401).json({ error: 'Sisselogimine on vajalik' });
    return;
  }
  req.userId = userId;
  next();
};
