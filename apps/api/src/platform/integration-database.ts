import { PrismaClient } from '@prisma/client';

/**
 * Migrated PostgreSQL for the integration specs. CI provides one; locally:
 * ELISE_TEST_DATABASE_URL=postgresql://… pnpm --filter @elise/api test
 * The database is emptied before each test, so its name must end with « _test ». The API and
 * worker specs share it and take turns: call `release` once the file is done.
 */
export async function openIntegrationDatabase(databaseUrl: string) {
  const url = new URL(databaseUrl);
  if (!url.pathname.endsWith('_test'))
    throw new Error('ELISE_TEST_DATABASE_URL must name a database that ends with _test');
  const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  // The lock belongs to one connection, so this client only ever opens one.
  url.searchParams.set('connection_limit', '1');
  const turn = new PrismaClient({ datasourceUrl: url.toString() });
  await turn.$executeRaw`SELECT pg_advisory_lock(hashtext('elise-integration-tests'))`;
  return {
    prisma,
    release: async () => {
      await prisma.$disconnect();
      await turn.$disconnect();
    },
  };
}
