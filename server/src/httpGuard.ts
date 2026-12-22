import type { IncomingMessage } from 'node:http';
import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]{4,20}$/i;

export function normalizeGaMeasurementId(raw?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !GA_MEASUREMENT_ID_RE.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

/** The built client only loads its own files, Google Fonts, Google avatars, and optional GA4. */
// GA4 hosts: https://developers.google.com/tag-platform/security/guides/csp
export function buildContentSecurityPolicy(options?: {
  analyticsEnabled?: boolean;
}): string {
  const analyticsEnabled = Boolean(options?.analyticsEnabled);
  const scriptSrc = analyticsEnabled
    ? "script-src 'self' https://www.googletagmanager.com"
    : "script-src 'self'";
  const imgSources = [
    "'self'",
    'data:',
    ...[3, 4, 5, 6].map((n) => `https://lh${n}.googleusercontent.com`),
    ...(analyticsEnabled
      ? [
          'https://*.google-analytics.com',
          'https://www.googletagmanager.com',
        ]
      : []),
  ].join(' ');
  const connectSrc = analyticsEnabled
    ? "connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com"
    : "connect-src 'self'";

  return [
    "default-src 'self'",
    scriptSrc,
    // React writes positions, sizes and colors as inline style attributes.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src ${imgSources}`,
    connectSrc,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function createSecurityHeaders(options?: {
  analyticsEnabled?: boolean;
}) {
  const csp = buildContentSecurityPolicy(options);
  return (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  };
}

export const setSecurityHeaders = createSecurityHeaders({ analyticsEnabled: false });

export function isSameOrigin(req: IncomingMessage): boolean {
  // Browsers set this themselves and it survives any proxy. They omit it on
  // plain http outside localhost, hence the Origin fallback.
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite) return fetchSite === 'same-origin' || fetchSite === 'none';

  const origin = req.headers.origin;
  // Browsers always send Origin on cross-origin writes; without it, this is not
  // a browser and there is no ambient cookie to abuse.
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/**
 * Rejects state-changing requests started by another origin. SameSite cookies
 * alone still allow other subdomains and other ports of the same host.
 */
export function requireSameOrigin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (SAFE_METHODS.has(req.method) || isSameOrigin(req)) {
    next();
    return;
  }
  res.status(403).json({ ok: false, error: 'Origen no permitido.' });
}

/** Final error handler: never exposes messages, paths or stack traces. */
export function handleHttpError(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(error);
    return;
  }
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(status).json({
      ok: false,
      error:
        status === 413 ? 'La solicitud es demasiado grande.' : 'Solicitud inválida.',
    });
    return;
  }
  console.error('[HTTP] Error no controlado:', error);
  res.status(500).json({ ok: false, error: 'Error interno del servidor.' });
}
