import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { query } from '../config/db.js';
import { AppError } from '../utils/errors.js';

export const AUTH_COOKIE_NAME = 'cloudshield_token';

export function signAuthToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export function setAuthCookie(res, token) {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE_NAME, { path: '/' });
}

function parseCookieHeader(cookieHeader) {
  if (!cookieHeader) return {};
  const cookies = {};
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      cookies[k] = decodeURIComponent(v);
    }
  }
  return cookies;
}

export async function requireAuth(req, _res, next) {
  try {
    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookieHeader(req.headers.cookie);
      if (cookies[AUTH_COOKIE_NAME]) {
        token = cookies[AUTH_COOKIE_NAME];
      }
    }

    if (!token) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }

    const decoded = jwt.verify(token, config.jwtSecret);
    const userRes = await query(
      'SELECT id, name, email, role, notification_preferences, created_at FROM users WHERE id = $1',
      [decoded.sub]
    );
    if (userRes.rows.length === 0) {
      return next(new AppError('Authenticated user no longer exists.', 401, 'UNAUTHORIZED'));
    }

    req.user = userRes.rows[0];
    return next();
  } catch {
    return next(new AppError('Invalid or expired session token.', 401, 'INVALID_TOKEN'));
  }
}

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Insufficient role permissions for this operation.', 403, 'FORBIDDEN'));
    }
    return next();
  };
}
