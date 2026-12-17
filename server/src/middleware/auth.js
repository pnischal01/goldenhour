import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { AppError } from '../utils/errors.js';

export const COOKIE_NAME = 'gh_token';
export const GUEST_COOKIE_NAME = 'gh_guest_token';

export function signToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: '7d' }
  );
}

export function signGuestToken(incidentId) {
  return jwt.sign(
    {
      sub: `guest:${incidentId}`,
      role: 'guest',
      purpose: 'guest_sos',
      incidentId: incidentId.toString(),
    },
    env.jwtSecret,
    { expiresIn: '2h' }
  );
}

export function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function setGuestCookie(res, token) {
  res.cookie(GUEST_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    path: '/',
    maxAge: 2 * 60 * 60 * 1000,
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    path: '/',
  });
}

export function parseCookieHeader(cookieHeader = '') {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

export async function authenticateToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (payload.purpose === 'guest_sos') return null;
    const user = await User.findById(payload.sub);
    return user || null;
  } catch {
    return null;
  }
}

export function authenticateGuestToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (payload.purpose !== 'guest_sos' || !payload.incidentId) return null;
    return {
      _id: `guest:${payload.incidentId}`,
      id: `guest:${payload.incidentId}`,
      role: 'guest',
      guestIncidentId: payload.incidentId,
      name: 'Guest Requester',
    };
  } catch {
    return null;
  }
}

export async function requireAuth(req, _res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
  }

  const user = await authenticateToken(token);
  if (!user) {
    return next(new AppError('Invalid or expired session', 401, 'UNAUTHORIZED'));
  }

  req.user = user;
  return next();
}

export async function requireAuthOrGuest(req, _res, next) {
  const userToken = req.cookies?.[COOKIE_NAME];
  if (userToken) {
    const user = await authenticateToken(userToken);
    if (user) {
      req.user = user;
      return next();
    }
  }

  const guestToken = req.cookies?.[GUEST_COOKIE_NAME] || req.headers['x-guest-token'];
  if (guestToken) {
    const guestUser = authenticateGuestToken(guestToken);
    if (guestUser) {
      req.user = guestUser;
      return next();
    }
  }

  return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
}

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Insufficient permissions', 403, 'FORBIDDEN'));
    }
    return next();
  };
}
