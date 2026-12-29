import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

const createdUser = {
  id: 'user-1',
  email: 'paul@example.com',
  username: 'paul',
  phone: null,
  displayName: 'Paul Martin',
  passwordHash: 'hash',
  mustChangePassword: false,
};

const installation = {
  username: 'paul',
  timezone: 'Europe/Paris',
  caregiver: { firstName: 'Paul', lastName: 'Martin', relation: 'Petit-fils' },
  resident: {
    firstName: 'Madeleine',
    lastName: 'Martin',
    dailyName: 'Madeleine',
    birthDate: '1942-04-03',
    language: 'Français' as const,
    addressAs: 'daily',
    customAddress: '',
  },
  life: ['alone' as const],
  mobility: 'independent' as const,
  senses: [],
  important: ['memory' as const, 'fall' as const],
  importantNote: 'Rassurer avec des phrases courtes.',
  habits: {
    Lever: { from: '07:30', to: '09:00', unknown: false },
    Coucher: { from: '21:00', to: '23:00', unknown: true },
  },
};

describe('AuthService bootstrap', () => {
  it('creates the first owner and an authenticated session atomically', async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      user: {
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockResolvedValueOnce(createdUser),
      },
      organization: { create: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      membership: { create: vi.fn().mockResolvedValue({ id: 'membership-1' }) },
      session: { create: vi.fn().mockResolvedValue({ id: 'session-1' }) },
      home: { create: vi.fn().mockResolvedValue({ id: 'home-1' }), update: vi.fn() },
      resident: { create: vi.fn().mockResolvedValue({ id: 'resident-1' }) },
      caregiverProfile: { create: vi.fn() },
      room: {
        createMany: vi.fn(),
        findMany: vi.fn().mockResolvedValue([{ id: 'room-1', name: 'Salon' }]),
      },
      residentContext: { create: vi.fn() },
      supportNeed: { createMany: vi.fn() },
      trustedContact: { create: vi.fn() },
      habitProfile: { create: vi.fn() },
      sensor: { updateMany: vi.fn() },
      configurationRevision: { create: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => unknown) =>
        Promise.resolve(callback(tx)),
      ),
    };
    const service = new AuthService(prisma as never);

    const result = await service.bootstrap({
      email: 'Paul@Example.com',
      displayName: 'Paul Martin',
      password: 'Elise-Test-2026!',
      installation,
    });

    expect(result.user).toEqual(
      expect.objectContaining({ email: 'paul@example.com', phone: null }),
    );
    expect(result.token).toHaveLength(43);
    expect(tx.membership.create).toHaveBeenCalledWith({
      data: { organizationId: 'org-1', userId: 'user-1', systemRole: 'OWNER' },
    });
    expect(tx.session.create).toHaveBeenCalledTimes(1);
    const homeCreate = tx.home.create.mock.calls[0]?.[0] as
      { data: Record<string, unknown> } | undefined;
    expect(homeCreate?.data).toMatchObject({
      installationStatus: 'DRAFT',
      learningStartedAt: null,
      name: 'Logement de Madeleine',
      timezone: 'Europe/Paris',
    });
    expect(tx.room.createMany).not.toHaveBeenCalled();
    const contextCreate = tx.residentContext.create.mock.calls[0]?.[0] as
      { data: { livesAlone: boolean } } | undefined;
    expect(contextCreate?.data.livesAlone).toBe(true);
    const needsCreate = tx.supportNeed.createMany.mock.calls[0]?.[0] as
      { data: Array<{ kind: string }> } | undefined;
    expect(needsCreate?.data.map((need) => need.kind)).toEqual(['MEMORY', 'FALL_RISK', 'OTHER']);
    expect(tx.habitProfile.create).toHaveBeenCalledTimes(2);
    expect(tx.membership.create).toHaveBeenCalledTimes(1);
    const revision = tx.configurationRevision.create.mock.calls[0]?.[0] as {
      data: { settings: unknown };
    };
    expect(JSON.stringify(revision.data.settings)).not.toContain('Temporaire-2026!');
    expect(JSON.stringify(revision.data.settings)).not.toContain('Elise-Test-2026!');
  });

  it('refuses a second owner claim', async () => {
    const tx = { $executeRaw: vi.fn(), user: { count: vi.fn().mockResolvedValue(1) } };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => unknown) =>
        Promise.resolve(callback(tx)),
      ),
    };
    const service = new AuthService(prisma as never);

    await expect(
      service.bootstrap({
        email: 'second@example.com',
        displayName: 'Second Owner',
        password: 'Elise-Test-2026!',
        installation,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('AuthService equipment discovery', () => {
  it('requires a session after the first account has been configured', async () => {
    const prisma = {
      user: { count: vi.fn().mockResolvedValue(1) },
      session: { findUnique: vi.fn() },
      sensor: { findMany: vi.fn() },
    };
    const service = new AuthService(prisma as never);

    await expect(service.bootstrapEquipment()).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.sensor.findMany).not.toHaveBeenCalled();
  });

  it('limits configured equipment discovery to an administrator home', async () => {
    const prisma = {
      user: { count: vi.fn().mockResolvedValue(1) },
      session: {
        findUnique: vi.fn().mockResolvedValue({
          userId: 'user-1',
          expiresAt: new Date(Date.now() + 60_000),
          user: {
            mustChangePassword: false,
            memberships: [{ systemRole: 'OWNER', disabledAt: null }],
          },
        }),
      },
      sensor: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const service = new AuthService(prisma as never);

    await expect(service.bootstrapEquipment('session-token')).resolves.toEqual([]);
    expect(prisma.sensor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          home: {
            organization: {
              memberships: {
                some: {
                  userId: 'user-1',
                  disabledAt: null,
                  systemRole: { in: ['OWNER', 'ADMINISTRATOR'] },
                },
              },
            },
          },
        },
      }),
    );
  });
});

describe('AuthService mobile login options', () => {
  it('returns only enabled users with a usable identifier', async () => {
    const prisma = {
      user: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'user-1', displayName: 'Paul Martin', username: 'paul', email: 'paul@example.com' },
          { id: 'user-2', displayName: 'Alice Martin', username: null, email: 'alice@example.com' },
          { id: 'user-3', displayName: 'Sans accès', username: null, email: null },
        ]),
      },
    };
    const service = new AuthService(prisma as never);

    await expect(service.loginOptions()).resolves.toEqual([
      { id: 'user-1', displayName: 'Paul Martin', identifier: 'paul' },
      { id: 'user-2', displayName: 'Alice Martin', identifier: 'alice@example.com' },
    ]);
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { displayName: 'asc' } }),
    );
  });
});

describe('AuthService expired sessions', () => {
  it('purges only sessions whose expiry has passed', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 3 });
    const service = new AuthService({ session: { deleteMany } } as never);

    await expect(service.purgeExpiredSessions()).resolves.toBe(3);
    const [query] = deleteMany.mock.calls[0] as [{ where: { expiresAt: { lt: Date } } }];
    expect(query.where.expiresAt.lt).toBeInstanceOf(Date);
  });

  it('keeps running when the database is unavailable', async () => {
    const deleteMany = vi.fn().mockRejectedValue(new Error('database down'));
    const service = new AuthService({ session: { deleteMany } } as never);

    await expect(service.purgeExpiredSessions()).resolves.toBe(0);
  });
});

describe('AuthService password change', () => {
  const setup = async (mustChangePassword: boolean) => {
    const account = {
      ...createdUser,
      passwordHash: await hash('Ancien-Mot-2026!'),
      mustChangePassword,
    };
    const tx = {
      session: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
      user: { update: vi.fn().mockResolvedValue({ ...account, mustChangePassword: false }) },
    };
    const prisma = {
      user: { findUniqueOrThrow: vi.fn().mockResolvedValue(account) },
      membership: { findFirstOrThrow: vi.fn().mockResolvedValue({ systemRole: 'CAREGIVER' }) },
      $transaction: vi.fn((callback: (client: typeof tx) => unknown) =>
        Promise.resolve(callback(tx)),
      ),
    };
    return { tx, service: new AuthService(prisma as never) };
  };

  it('replaces a temporary password and signs every other device out', async () => {
    const { tx, service } = await setup(true);
    await expect(
      service.changePassword('user-1', 'session-1', 'Nouveau-Mot-2026!'),
    ).resolves.toMatchObject({ mustChangePassword: false });
    expect(tx.session.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', id: { not: 'session-1' } },
    });
  });

  it('asks for the current password otherwise', async () => {
    const { tx, service } = await setup(false);
    await expect(
      service.changePassword('user-1', 'session-1', 'Nouveau-Mot-2026!'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.changePassword('user-1', 'session-1', 'Nouveau-Mot-2026!', 'Mauvais-Mot-2026!'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.user.update).not.toHaveBeenCalled();
    await expect(
      service.changePassword('user-1', 'session-1', 'Nouveau-Mot-2026!', 'Ancien-Mot-2026!'),
    ).resolves.toMatchObject({ id: 'user-1' });
  });
});
