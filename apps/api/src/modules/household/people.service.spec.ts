import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PeopleService } from './people.service';

const actorMembership = (role: 'OWNER' | 'ADMINISTRATOR') => ({
  organizationId: 'org-1',
  systemRole: role,
  organization: { homes: [{ id: 'home-1', primaryResidentId: 'resident-1' }] },
});

describe('PeopleService access hierarchy', () => {
  it('only lets the owner create another administrator', async () => {
    const prisma = {
      membership: { findFirst: vi.fn().mockResolvedValue(actorMembership('ADMINISTRATOR')) },
    };
    const service = new PeopleService(prisma as never);

    await expect(
      service.create('admin-1', {
        firstName: 'Sophie',
        lastName: 'Martin',
        phone: '0600000000',
        email: '',
        relation: 'Fille',
        isEmergency: false,
        access: {
          role: 'ADMINISTRATOR',
          username: 'sophie',
          temporaryPassword: 'Temporaire-2026!',
        },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('never lets the protected owner be disabled', async () => {
    const prisma = {
      membership: { findFirst: vi.fn().mockResolvedValue(actorMembership('OWNER')) },
      trustedContact: {
        findFirstOrThrow: vi.fn().mockResolvedValue({
          id: 'owner-contact',
          userId: 'owner-1',
          user: {
            memberships: [{ id: 'membership-owner', systemRole: 'OWNER', disabledAt: null }],
          },
        }),
      },
    };
    const service = new PeopleService(prisma as never);

    await expect(
      service.updateAccess('owner-1', 'owner-contact', { action: 'disable' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('revokes sessions while preserving the contact when access is disabled', async () => {
    const tx = {
      membership: { update: vi.fn() },
      session: { deleteMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    const prisma = {
      membership: { findFirst: vi.fn().mockResolvedValue(actorMembership('ADMINISTRATOR')) },
      trustedContact: {
        findFirstOrThrow: vi.fn().mockResolvedValue({
          id: 'caregiver-contact',
          userId: 'caregiver-1',
          user: {
            memberships: [
              { id: 'membership-caregiver', systemRole: 'CAREGIVER', disabledAt: null },
            ],
          },
        }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = new PeopleService(prisma as never);

    await service.updateAccess('admin-1', 'caregiver-contact', { action: 'disable' });

    const membershipUpdate = tx.membership.update.mock.calls[0]?.[0] as
      { where: { id: string }; data: { disabledAt: Date } } | undefined;
    expect(membershipUpdate?.where.id).toBe('membership-caregiver');
    expect(membershipUpdate?.data.disabledAt).toBeInstanceOf(Date);
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'caregiver-1' } });
    expect(prisma.trustedContact.findFirstOrThrow).toHaveBeenCalledOnce();
  });

  it('does not enable an archived account without restoring the contact', async () => {
    const prisma = {
      membership: { findFirst: vi.fn().mockResolvedValue(actorMembership('ADMINISTRATOR')) },
      trustedContact: {
        findFirstOrThrow: vi.fn().mockResolvedValue({
          id: 'archived-contact',
          archivedAt: new Date(),
          userId: 'caregiver-1',
          user: {
            memberships: [
              { id: 'membership-caregiver', systemRole: 'CAREGIVER', disabledAt: new Date() },
            ],
          },
        }),
      },
      $transaction: vi.fn(),
    };
    const service = new PeopleService(prisma as never);

    await expect(
      service.updateAccess('admin-1', 'archived-contact', { action: 'enable' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('restores the contact separately and leaves account access disabled', async () => {
    const tx = {
      trustedContact: { update: vi.fn() },
      membership: { update: vi.fn() },
      session: { deleteMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    const prisma = {
      membership: { findFirst: vi.fn().mockResolvedValue(actorMembership('ADMINISTRATOR')) },
      trustedContact: {
        findFirstOrThrow: vi.fn().mockResolvedValue({
          id: 'archived-contact',
          archivedAt: new Date(),
          userId: 'caregiver-1',
          user: {
            memberships: [
              { id: 'membership-caregiver', systemRole: 'CAREGIVER', disabledAt: null },
            ],
          },
        }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = new PeopleService(prisma as never);

    await service.updateAccess('admin-1', 'archived-contact', { action: 'restore' });

    expect(tx.trustedContact.update).toHaveBeenCalledWith({
      where: { id: 'archived-contact' },
      data: { archivedAt: null },
    });
    const membershipUpdate = tx.membership.update.mock.calls[0]?.[0] as
      { where: { id: string }; data: { disabledAt: unknown } } | undefined;
    expect(membershipUpdate?.where.id).toBe('membership-caregiver');
    expect(membershipUpdate?.data.disabledAt).toBeInstanceOf(Date);
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'caregiver-1' } });
    const auditEntry = tx.auditLog.create.mock.calls[0]?.[0] as
      { data: { action: string } } | undefined;
    expect(auditEntry?.data.action).toBe('PERSON_RESTORED');
  });

  it('explains that an e-mail, a phone or a username is already used', async () => {
    const duplicate = Object.assign(new Error('duplicate'), { code: 'P2002' });
    const prisma = {
      membership: { findFirst: vi.fn().mockResolvedValue(actorMembership('OWNER')) },
      trustedContact: {
        findFirstOrThrow: vi.fn().mockResolvedValue({
          id: 'contact-1',
          firstName: 'Sophie',
          lastName: 'Martin',
          userId: null,
          user: null,
        }),
      },
      $transaction: vi.fn().mockRejectedValue(duplicate),
    };
    const service = new PeopleService(prisma as never);

    await expect(
      service.update('owner-1', 'contact-1', { email: 'paul@example.com' }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.updateAccess('owner-1', 'contact-1', {
        action: 'create',
        role: 'CAREGIVER',
        username: 'paul',
        temporaryPassword: 'Temporaire-2026!',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
