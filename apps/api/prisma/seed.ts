import { PrismaClient } from '@prisma/client';
import { parseKey } from '../src/core/crypto/field-cipher';
import { seedBrookfieldStatement } from '../src/dev/seed-brookfield-statement';
import { seedBrookfield } from '../src/dev/seed-brookfield';
import { seedRiverside } from '../src/dev/seed-riverside';
import { seedUsers } from '../src/dev/seed-users';

//   pnpm db:seed     creates Brookfield Academy, Riverside Montessori and the demo users if they aren't there
//   pnpm db:reseed   deletes Brookfield (only) and creates it again, then re-links the demo users
// Logs counts only, never names or phone numbers. Development only.

/** Setup mistakes: their messages hold no data, so they're safe to print. */
class SeedSetupError extends Error {}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production')
    throw new SeedSetupError('the demo seed never runs in production');
  const password = process.env.SEED_USER_PASSWORD;
  if (!password || password.length < 10)
    throw new SeedSetupError('set SEED_USER_PASSWORD (10+ characters) in .env');
  const keys = {
    fieldKey: parseKey(process.env.FIELD_ENCRYPTION_KEY ?? '', 'FIELD_ENCRYPTION_KEY'),
    hashKey: parseKey(process.env.PHONE_HASH_KEY ?? '', 'PHONE_HASH_KEY'),
  };
  const prisma = new PrismaClient();
  try {
    const brookfield = await seedBrookfield(prisma, keys, {
      reset: process.argv.includes('--reset'),
    });
    console.log(
      brookfield.outcome === 'exists'
        ? 'seed: Brookfield Academy already exists. Run `pnpm db:reseed` to recreate it.'
        : `seed: Brookfield Academy ${brookfield.outcome} (${brookfield.fixture.classes.length} classes, ${brookfield.fixture.families.length} families, ${brookfield.fixture.guardians.length} guardians, ${brookfield.fixture.students.length} students)`,
    );
    const demoStatement = await seedBrookfieldStatement(prisma, {
      schoolId: brookfield.schoolId,
      fixture: brookfield.fixture,
      fileStorageDir: process.env.FILE_STORAGE_DIR ?? '.data/files',
      fileMasterKey: parseKey(process.env.FILE_MASTER_KEY ?? '', 'FILE_MASTER_KEY'),
    });
    console.log(
      demoStatement.status === 'created'
        ? `seed: Brookfield demo statement ready (${demoStatement.credits} payments, ${demoStatement.matched} matched, ${demoStatement.toConfirm} to confirm)`
        : `seed: Brookfield demo statement skipped (${demoStatement.status})`,
    );
    const riverside = await seedRiverside(prisma, keys);
    console.log(
      riverside.outcome === 'exists'
        ? 'seed: Riverside Montessori already exists.'
        : `seed: Riverside Montessori created (${riverside.students} students)`,
    );
    console.log(
      `seed: ${await seedUsers(prisma, password)} demo users ready (password from SEED_USER_PASSWORD)`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  // Name the error type only: Prisma messages can include row values.
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? ` (${String(error.code)})`
      : '';
  console.error(
    `seed failed: ${error instanceof SeedSetupError ? error.message : error instanceof Error ? error.name + code : 'unknown error'}`,
  );
  process.exitCode = 1;
});
