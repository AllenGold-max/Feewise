import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ONBOARDING_ACCESS_DAYS } from '@feewise/shared';
import { hashPassword } from '../core/auth/passwords';
import { daysFrom } from '../core/tenant/operator-access';

// Feewise team commands that have no screen (PLAN.md §1, Phase 7). Run where the API runs:
//   pnpm --filter @feewise/api ops create-operator <email> <name>
//   pnpm --filter @feewise/api ops assign-operator <email> <school-slug>
//   pnpm --filter @feewise/api ops reset-password <email>
// In production: node dist/cli/ops.js <command> ...
// A new password is printed once, on this terminal only; it never goes to the logs.

const email = z.string().trim().toLowerCase().email();
const USAGE = `Usage:
  ops create-operator <email> <name>     a Feewise operator account, with a one-time password
  ops assign-operator <email> <slug>     assign an operator to a school (the proprietor approves access)
  ops reset-password <email>             a new one-time password for someone locked out`;

class UsageError extends Error {}

const newPassword = () => randomBytes(15).toString('base64url');

async function main(prisma: PrismaClient, [command, ...args]: string[]): Promise<string> {
  switch (command) {
    case 'create-operator': {
      const [rawEmail, ...nameParts] = args;
      const address = email.safeParse(rawEmail);
      const name = nameParts.join(' ').trim();
      if (!address.success || name.length < 2)
        throw new UsageError('create-operator needs an email and a name');
      if (await prisma.user.findUnique({ where: { email: address.data } }))
        throw new UsageError('That email already has an account');
      const password = newPassword();
      await prisma.user.create({
        data: {
          email: address.data,
          name,
          platformRole: 'OPERATOR',
          passwordHash: await hashPassword(password),
        },
      });
      return `Operator ${address.data} created.\nOne-time password: ${password}\nSign in, then change it under Menu > Change password.`;
    }
    case 'assign-operator': {
      const [rawEmail, slug] = args;
      const address = email.safeParse(rawEmail);
      if (!address.success || !slug)
        throw new UsageError('assign-operator needs an email and a school slug');
      const user = await prisma.user.findUnique({ where: { email: address.data } });
      if (user?.platformRole !== 'OPERATOR') throw new UsageError('That email isn’t an operator');
      const school = await prisma.school.findUnique({ where: { slug } });
      if (!school) throw new UsageError('No school has that slug');
      // Before the school has a proprietor, onboarding access starts now; after, the proprietor approves it.
      const hasProprietor =
        (await prisma.schoolMembership.count({
          where: { schoolId: school.id, role: 'PROPRIETOR' },
        })) > 0;
      const access = hasProprietor
        ? {
            status: 'PENDING' as const,
            expiresAt: null,
            requestedAt: new Date(),
            decidedAt: null,
            decidedById: null,
          }
        : {
            status: 'ACTIVE' as const,
            expiresAt: daysFrom(new Date(), ONBOARDING_ACCESS_DAYS),
            decidedAt: new Date(),
            decidedById: null,
          };
      await prisma.operatorAssignment.upsert({
        where: { schoolId_userId: { schoolId: school.id, userId: user.id } },
        update: access,
        create: { schoolId: school.id, userId: user.id, ...access },
      });
      await prisma.auditLog.create({
        data: {
          schoolId: school.id,
          action: 'operator.assign',
          entityType: 'User',
          entityId: user.id,
        },
      });
      return hasProprietor
        ? `${address.data} is assigned to ${school.name}. The proprietor approves their access on the People page.`
        : `${address.data} can open ${school.name} for ${ONBOARDING_ACCESS_DAYS} days while it's set up.`;
    }
    case 'reset-password': {
      const address = email.safeParse(args[0]);
      if (!address.success) throw new UsageError('reset-password needs an email');
      const user = await prisma.user.findUnique({ where: { email: address.data } });
      if (!user) throw new UsageError('No account has that email');
      const password = newPassword();
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(password) },
      });
      await prisma.auditLog.create({
        data: { action: 'auth.password_reset', entityType: 'User', entityId: user.id },
      });
      return `New one-time password for ${address.data}: ${password}\nAsk them to change it under Menu > Change password.`;
    }
    default:
      throw new UsageError(command ? `Unknown command: ${command}` : 'No command given');
  }
}

const prisma = new PrismaClient();
main(prisma, process.argv.slice(2))
  .then((message) => console.log(message))
  .catch((error: unknown) => {
    // Prisma messages can carry row values: name the error type only.
    console.error(
      error instanceof UsageError
        ? `${error.message}\n\n${USAGE}`
        : `Failed: ${error instanceof Error ? error.name : 'unknown error'}`,
    );
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
