import type { NextFunction, Request, Response } from 'express';
import type { AuthStore, AuthUserRecord } from './authStore.js';
import type { GoogleAuthService } from './googleAuth.js';

export interface AdminAuthOptions {
  adminEmail?: string;
  authStore?: AuthStore | null;
  googleAuth?: GoogleAuthService | null;
}

export interface AdminRequest extends Request {
  adminUser?: AuthUserRecord;
}

export class AdminAuth {
  private readonly adminEmail: string;
  private readonly authStore: AuthStore | null;
  private readonly googleAuth: GoogleAuthService | null;

  constructor(options: AdminAuthOptions = {}) {
    this.adminEmail = (
      options.adminEmail ??
      process.env.ADMIN_EMAIL ??
      ''
    )
      .trim()
      .toLowerCase();
    this.authStore = options.authStore ?? null;
    this.googleAuth = options.googleAuth ?? null;
  }

  public isConfigured(): boolean {
    return Boolean(this.adminEmail && this.authStore && this.googleAuth);
  }

  public isAdminEmail(email?: string | null): boolean {
    if (!this.adminEmail || !email) return false;
    return email.trim().toLowerCase() === this.adminEmail;
  }

  public getAdminUserFromRequest(req: Request): AuthUserRecord | null {
    if (!this.authStore || !this.googleAuth) return null;
    const userId = this.googleAuth.getUserIdFromCookieHeader(req.headers.cookie);
    if (!userId) return null;
    const user = this.authStore.getUserById(userId);
    if (!user || user.blocked || !this.isAdminEmail(user.email)) return null;
    return user;
  }

  public requireAdmin = (
    req: Request,
    res: Response,
    next: NextFunction
  ): void => {
    if (!this.isConfigured()) {
      res.status(503).json({
        ok: false,
        error:
          'Acceso de administrador no configurado. Define ADMIN_EMAIL en .env y configura Google OAuth.',
      });
      return;
    }
    if (!this.authStore || !this.googleAuth) {
      res.status(503).json({
        ok: false,
        error: 'Autenticación de administrador no disponible.',
      });
      return;
    }
    const userId = this.googleAuth.getUserIdFromCookieHeader(req.headers.cookie);
    const user = userId ? this.authStore.getUserById(userId) : null;
    if (!user) {
      res.status(401).json({
        ok: false,
        error: 'Inicia sesión con Google para acceder al panel.',
      });
      return;
    }
    if (user.blocked) {
      res.status(403).json({
        ok: false,
        error: 'Esta cuenta está bloqueada.',
      });
      return;
    }
    if (!this.isAdminEmail(user.email)) {
      res.status(403).json({
        ok: false,
        error: 'Esta cuenta de Google no tiene permisos de administrador.',
      });
      return;
    }
    (req as AdminRequest).adminUser = user;
    next();
  };
}
