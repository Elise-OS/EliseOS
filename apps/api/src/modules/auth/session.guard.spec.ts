import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SessionGuard } from './session.guard';

const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);

function setup(session: { expiresAt: Date; phone?: boolean }, headers: Record<string, string>) {
  const prisma = {
    session: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
        expiresAt: session.expiresAt,
        user: { mustChangePassword: false },
        pushSubscriptions: session.phone ? [{ id: 'phone-1' }] : [],
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    membership: { findFirst: vi.fn().mockResolvedValue({ id: 'membership-1' }) },
  };
  const response = { headersSent: false, cookie: vi.fn() };
  const request = {
    path: '/api/v1/overview',
    header: (name: string) => headers[name],
    cookies: headers.cookie ? { elise_session: headers.cookie } : {},
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  };
  const newEnd = () =>
    (prisma.session.updateMany.mock.calls[0]?.[0] as { data: { expiresAt: Date } } | undefined)
      ?.data.expiresAt;
  return {
    prisma,
    response,
    newEnd,
    run: () => new SessionGuard(prisma as never).canActivate(context as never),
  };
}

describe('SessionGuard', () => {
  it('keeps a browser in use signed in, cookie included', async () => {
    const test = setup({ expiresAt: inDays(3) }, { cookie: 'browser-token' });
    await expect(test.run()).resolves.toBe(true);
    expect(test.newEnd()!.getTime()).toBeGreaterThan(inDays(29).getTime());
    expect(test.response.cookie).toHaveBeenCalledWith(
      'elise_session',
      'browser-token',
      expect.objectContaining({ httpOnly: true, sameSite: 'strict', maxAge: 30 * DAY }),
    );
  });

  it('keeps a phone that receives the alerts signed in for a year', async () => {
    const test = setup(
      { expiresAt: inDays(3), phone: true },
      { authorization: 'Bearer phone-token' },
    );
    await expect(test.run()).resolves.toBe(true);
    expect(test.newEnd()!.getTime()).toBeGreaterThan(inDays(360).getTime());
    expect(test.response.cookie).not.toHaveBeenCalled();
  });

  it('writes at most once a day', async () => {
    const test = setup({ expiresAt: inDays(29.5) }, { cookie: 'browser-token' });
    await expect(test.run()).resolves.toBe(true);
    expect(test.prisma.session.updateMany).not.toHaveBeenCalled();
    expect(test.response.cookie).not.toHaveBeenCalled();
  });

  it('never brings an expired session back', async () => {
    const test = setup({ expiresAt: inDays(-1), phone: true }, { cookie: 'browser-token' });
    await expect(test.run()).rejects.toBeInstanceOf(UnauthorizedException);
    expect(test.prisma.session.updateMany).not.toHaveBeenCalled();
  });
});
