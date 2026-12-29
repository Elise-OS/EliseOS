import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { databaseRefusal, isTemporaryFailure } from './database-errors';

const refusal = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('refused', { code, clientVersion: 'test' });

describe('Refusals of the database', () => {
  it('answers "not found" for an item deleted in the meantime', () => {
    expect(databaseRefusal(refusal('P2025'))).toBeInstanceOf(NotFoundException);
  });

  it('answers "conflict" for a value already used', () => {
    expect(databaseRefusal(refusal('P2002'))).toBeInstanceOf(ConflictException);
  });

  it('leaves every other error alone', () => {
    expect(databaseRefusal(refusal('P1001'))).toBeNull();
    expect(databaseRefusal(new Error('boom'))).toBeNull();
    expect(databaseRefusal(undefined)).toBeNull();
  });

  it('tells a database that restarts from a request it will never accept', () => {
    expect(isTemporaryFailure(refusal('P1001'))).toBe(true);
    expect(isTemporaryFailure(refusal('P2028'))).toBe(true);
    expect(
      isTemporaryFailure(new Prisma.PrismaClientInitializationError('unreachable', 'test')),
    ).toBe(true);
    expect(isTemporaryFailure(refusal('P2003'))).toBe(false);
    expect(isTemporaryFailure(new Error('boom'))).toBe(false);
  });
});
