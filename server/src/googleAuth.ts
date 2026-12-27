import crypto from 'node:crypto';
import express, { Request, Response } from 'express';
import { AuthStore, AuthUserRecord, GoogleProfileInput } from './authStore.js';

export const AUTH_COOKIE_NAME = 'drawsomething_auth';
const OAUTH_STATE_COOKIE = 'drawsomething_oauth_state';
const OAUTH_REDIRECT_COOKIE = 'drawsomething_oauth_redirect';
const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OAUTH_STATE_TTL_SEC = 10 * 60;
/** Exact matches only: browsers read variants such as `/\evil.com` as a host. */
const LOGIN_REDIRECTS: readonly string[] = ['/', '/admin'];

function safeLoginRedirect(raw: unknown): string {
  return typeof raw === 'string' && LOGIN_REDIRECTS.includes(raw) ? raw : '/';
}

export interface GoogleAuthOptions {
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  sessionSecret?: string;
  sessionTtlMs?: number;
  adminEmail?: string;
  authStore?: AuthStore | null;
  fetchImpl?: typeof fetch;
}

interface SessionTokenPayload {
  uid: number;
  exp: number;
  nonce: string;
  /** User's session version at login. Absent in older tokens, meaning 0. */
  ver?: number;
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export function parseCookieHeader(header?: string | string[]): Record<string, string> {
  const cookies: Record<string, string> = {};
  const raw = Array.isArray(header) ? header.join('; ') : header;
  if (!raw) return cookies;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

function isSecureRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  return req.secure || proto === 'https';
}

function cookieAttributes(req: Request, maxAgeSec: number): string {
  return [
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
    ...(isSecureRequest(req) ? ['Secure'] : []),
  ].join('; ');
}

function decodeGoogleIdToken(idToken: string, expectedClientId: string): GoogleProfileInput {
  const parts = idToken.split('.');
  if (parts.length < 2) throw new Error('Token de Google inválido.');
  const payload = JSON.parse(fromBase64Url(parts[1]).toString('utf8')) as {
    iss?: string;
    aud?: string;
    exp?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };

  if (
    payload.iss !== 'accounts.google.com' &&
    payload.iss !== 'https://accounts.google.com'
  ) {
    throw new Error('Emisor de Google inválido.');
  }
  if (payload.aud !== expectedClientId) {
    throw new Error('Audiencia de Google inválida.');
  }
  if (typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) {
    throw new Error('Token de Google expirado.');
  }
  if (!payload.sub || !payload.email) {
    throw new Error('Perfil de Google incompleto.');
  }
  // Admin access is granted by email, so an unproven address must never log in.
  if (payload.email_verified !== true) {
    throw new Error('El correo de Google no está verificado.');
  }
  return {
    sub: payload.sub,
    email: payload.email,
    name: payload.name?.trim() || payload.email.split('@')[0] || 'Jugador',
    picture: typeof payload.picture === 'string' ? payload.picture : null,
  };
}

export function toPublicAuthUser(user: AuthUserRecord) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    picture: user.pictureUrl,
    stats: user.stats,
  };
}

export class GoogleAuthService {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly configuredRedirectUri: string;
  private readonly sessionSecret: string;
  private readonly sessionTtlMs: number;
  private readonly adminEmail: string;
  private readonly authStore: AuthStore | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GoogleAuthOptions = {}) {
    this.clientId = (options.clientId ?? process.env.GOOGLE_CLIENT_ID ?? '').trim();
    this.clientSecret = (
      options.clientSecret ??
      process.env.GOOGLE_CLIENT_SECRET ??
      ''
    ).trim();
    this.configuredRedirectUri = (
      options.redirectUri ??
      process.env.GOOGLE_REDIRECT_URI ??
      ''
    ).trim();
    this.sessionSecret =
      options.sessionSecret?.trim() ||
      process.env.AUTH_SESSION_SECRET?.trim() ||
      crypto.randomBytes(32).toString('hex');
    this.sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.adminEmail = (
      options.adminEmail ??
      process.env.ADMIN_EMAIL ??
      ''
    )
      .trim()
      .toLowerCase();
    this.authStore = options.authStore ?? null;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret);
  }

  public isAdminEmail(email?: string | null): boolean {
    if (!this.adminEmail || !email) return false;
    return email.trim().toLowerCase() === this.adminEmail;
  }

  private redirectUriFor(req: Request): string {
    if (this.configuredRedirectUri) return this.configuredRedirectUri;
    return `${req.protocol}://${req.get('host')}/api/auth/google/callback`;
  }

  private signSession(encodedPayload: string): string {
    return toBase64Url(
      crypto
        .createHmac('sha256', this.sessionSecret)
        .update(encodedPayload, 'utf8')
        .digest()
    );
  }

  private issueSessionToken(userId: number): string {
    const payload: SessionTokenPayload = {
      uid: userId,
      exp: Date.now() + this.sessionTtlMs,
      nonce: crypto.randomBytes(8).toString('hex'),
      ver: this.authStore?.getSessionVersion(userId) ?? 0,
    };
    const encoded = toBase64Url(JSON.stringify(payload));
    return `${encoded}.${this.signSession(encoded)}`;
  }

  private verifySessionToken(token: string): number | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    if (!encoded || !signature) return null;
    const expected = this.signSession(encoded);
    const givenBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (givenBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(givenBuf, expectedBuf)) return null;
    try {
      const parsed = JSON.parse(
        fromBase64Url(encoded).toString('utf8')
      ) as Partial<SessionTokenPayload>;
      if (typeof parsed.uid !== 'number' || typeof parsed.exp !== 'number') {
        return null;
      }
      if (Date.now() > parsed.exp) return null;
      if (
        this.authStore &&
        this.authStore.getSessionVersion(parsed.uid) !== (parsed.ver ?? 0)
      ) {
        return null;
      }
      return parsed.uid;
    } catch {
      return null;
    }
  }

  public getUserIdFromCookieHeader(header?: string | string[]): number | null {
    const cookies = parseCookieHeader(header);
    const token = cookies[AUTH_COOKIE_NAME];
    if (!token) return null;
    return this.verifySessionToken(token);
  }

  public createRouter(): express.Router {
    const authStore = this.authStore;
    const router = express.Router();

    router.get('/me', (req: Request, res: Response) => {
      if (!authStore) {
        res.json({ ok: true, googleConfigured: false, user: null });
        return;
      }
      const userId = this.getUserIdFromCookieHeader(req.headers.cookie);
      const foundUser = userId ? authStore.getUserById(userId) : null;
      const user = foundUser && !foundUser.blocked ? foundUser : null;
      res.json({
        ok: true,
        googleConfigured: this.isConfigured(),
        user: user
          ? {
              ...toPublicAuthUser(user),
              isAdmin: this.isAdminEmail(user.email),
            }
          : null,
      });
    });

    router.get('/google', (req: Request, res: Response) => {
      if (!authStore || !this.isConfigured()) {
        res.status(503).json({
          ok: false,
          error:
            'Inicio de sesión con Google no configurado. Agrega GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en .env.',
        });
        return;
      }
      const state = crypto.randomBytes(24).toString('hex');
      const redirectUri = this.redirectUriFor(req);
      const requestedRedirect = safeLoginRedirect(req.query.redirect);
      const cookies = [
        `${OAUTH_STATE_COOKIE}=${encodeURIComponent(state)}; ${cookieAttributes(
          req,
          OAUTH_STATE_TTL_SEC
        )}`,
        `${OAUTH_REDIRECT_COOKIE}=${encodeURIComponent(requestedRedirect)}; ${cookieAttributes(
          req,
          OAUTH_STATE_TTL_SEC
        )}`,
      ];
      res.setHeader('Set-Cookie', cookies);
      const params = new URLSearchParams({
        client_id: this.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        prompt: 'select_account',
      });
      res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
    });

    router.get('/google/callback', async (req: Request, res: Response) => {
      const cookiesBefore = parseCookieHeader(req.headers.cookie);
      const requestedRedirect = safeLoginRedirect(
        cookiesBefore[OAUTH_REDIRECT_COOKIE]
      );
      const clearOAuthCookies = [
        `${OAUTH_STATE_COOKIE}=; ${cookieAttributes(req, 0)}`,
        `${OAUTH_REDIRECT_COOKIE}=; ${cookieAttributes(req, 0)}`,
      ];
      if (!authStore || !this.isConfigured()) {
        res.setHeader('Set-Cookie', clearOAuthCookies);
        res.redirect('/?auth_error=config');
        return;
      }

      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const state = typeof req.query.state === 'string' ? req.query.state : '';
      const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
      const savedState = cookiesBefore[OAUTH_STATE_COOKIE];

      if (oauthError || !code || !state || !savedState || state !== savedState) {
        res.setHeader('Set-Cookie', clearOAuthCookies);
        res.redirect('/?auth_error=state');
        return;
      }

      try {
        const redirectUri = this.redirectUriFor(req);
        const tokenResponse = await this.fetchImpl(
          'https://oauth2.googleapis.com/token',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              code,
              client_id: this.clientId,
              client_secret: this.clientSecret,
              redirect_uri: redirectUri,
              grant_type: 'authorization_code',
            }).toString(),
          }
        );
        if (!tokenResponse.ok) {
          const errBody = await tokenResponse.text().catch(() => '');
          throw new Error(
            `Google token exchange failed (${tokenResponse.status}): ${errBody.slice(0, 300)}`
          );
        }
        const tokenJson = (await tokenResponse.json()) as { id_token?: string };
        if (!tokenJson.id_token) {
          throw new Error('Google no devolvió id_token.');
        }
        const profile = decodeGoogleIdToken(tokenJson.id_token, this.clientId);
        const user = authStore.upsertGoogleUser(profile);
        if (user.blocked) {
          res.setHeader('Set-Cookie', clearOAuthCookies);
          res.redirect('/?auth_error=blocked');
          return;
        }
        const sessionToken = this.issueSessionToken(user.id);
        console.log(`[Auth] Sesión iniciada con Google: ${user.email} (id=${user.id})`);
        const maxAgeSec = Math.floor(this.sessionTtlMs / 1000);
        res.setHeader('Set-Cookie', [
          ...clearOAuthCookies,
          `${AUTH_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; ${cookieAttributes(
            req,
            maxAgeSec
          )}`,
        ]);
        res.redirect(requestedRedirect);
      } catch (error) {
        console.warn('[Auth] Error al iniciar sesión con Google:', error);
        res.setHeader('Set-Cookie', clearOAuthCookies);
        res.redirect('/?auth_error=callback');
      }
    });

    router.post('/logout', (req: Request, res: Response) => {
      const userId = this.getUserIdFromCookieHeader(req.headers.cookie);
      if (userId) authStore?.revokeSessions(userId);
      res.setHeader('Set-Cookie', `${AUTH_COOKIE_NAME}=; ${cookieAttributes(req, 0)}`);
      res.json({ ok: true });
    });

    return router;
  }
}
