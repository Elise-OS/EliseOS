import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMobileApiAuthError, MobileApiError, mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { newPasswordIssue } from './new-password';

const server = {
  id: 'password-test',
  instanceId: 'password-test',
  url: 'http://elise.local:8090',
  urls: ['http://elise.local:8090'],
} as unknown as SavedServer;

afterEach(() => vi.unstubAllGlobals());

describe('The first password of an invited person', () => {
  it('is long enough and typed the same way twice', () => {
    expect(newPasswordIssue('court', 'court')).toBe('too-short');
    expect(newPasswordIssue('un-mot-de-passe', 'un-mot-de-pase')).toBe('different');
    expect(newPasswordIssue('un-mot-de-passe', 'un-mot-de-passe')).toBeNull();
  });

  it('is sent without asking again for the temporary one', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);

    await mobileApi.replaceTemporaryPassword(server, 'session', 'un-mot-de-passe');

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://elise.local:8090/api/v1/auth/change-password');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify({ newPassword: 'un-mot-de-passe' }));
  });
});

describe('Signing out by itself', () => {
  it('happens when the session is gone, not when one action is refused', () => {
    expect(isMobileApiAuthError(new MobileApiError('HTTP 401', 'HTTP', 401))).toBe(true);
    expect(isMobileApiAuthError(new MobileApiError('HTTP 403', 'HTTP', 403))).toBe(false);
  });
});
