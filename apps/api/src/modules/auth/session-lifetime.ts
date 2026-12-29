import type { Request, Response } from 'express';

const DAY_MS = 86_400_000;

/** A browser that is not used any more stops opening the home after a month. */
export const SESSION_LIFETIME_MS = 30 * DAY_MS;

/**
 * A phone that receives the alerts can stay in a pocket for months without the app being opened:
 * nothing happened. Its session must still be there the day something does, so it lasts a year.
 * Signing out, disabling the access or resetting the password still ends it at once.
 */
export const ALERTED_PHONE_LIFETIME_MS = 365 * DAY_MS;

export const sessionExpiry = (lifetimeMs = SESSION_LIFETIME_MS, now = Date.now()): Date =>
  new Date(now + lifetimeMs);

/** The new end of a session in use, or null when it was already extended in the last day. */
export function extendedExpiry(expiresAt: Date, lifetimeMs: number, now = Date.now()): Date | null {
  return expiresAt.getTime() < now + lifetimeMs - DAY_MS ? sessionExpiry(lifetimeMs, now) : null;
}

export function setSessionCookie(request: Request, response: Response, token: string): void {
  const forwardedProtocol = request.header('x-forwarded-proto')?.split(',')[0]?.trim();
  response.cookie('elise_session', token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.COOKIE_SECURE === 'true' || forwardedProtocol === 'https',
    maxAge: SESSION_LIFETIME_MS,
    path: '/',
  });
}
