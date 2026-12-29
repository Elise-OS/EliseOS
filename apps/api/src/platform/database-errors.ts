import { ConflictException, type HttpException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

/** The value breaks a uniqueness rule: e-mail, phone, username, priority… */
export const isDuplicate = (error: unknown): boolean => codeOf(error) === 'P2002';

/** The row to read, change or delete is not there (any more). */
const isMissing = (error: unknown): boolean => codeOf(error) === 'P2025';

/**
 * Two refusals of the database are ordinary situations, not breakdowns: someone else deleted the
 * item, or the value is taken. Without this, the apps got a 500 "Internal server error" for both.
 */
export function databaseRefusal(error: unknown): HttpException | null {
  if (isMissing(error))
    return new NotFoundException('Cet élément n’existe plus.', { cause: error });
  if (isDuplicate(error))
    return new ConflictException('Cette valeur est déjà utilisée.', { cause: error });
  return null;
}

/** Unreachable, connection closed, pool exhausted, transaction timed out or deadlocked. */
const TEMPORARY_CODES = new Set([
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
  'P2028',
  'P2034',
  'P2037',
]);

/** The database is restarting or overloaded: the same work can succeed a moment later. */
export function isTemporaryFailure(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientUnknownRequestError ||
    error instanceof Prisma.PrismaClientRustPanicError ||
    TEMPORARY_CODES.has(String(codeOf(error)))
  );
}
