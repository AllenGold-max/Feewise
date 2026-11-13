import type { PrismaClient } from '@prisma/client';
import { hashPassword } from '../core/auth/passwords';
import { daysFrom } from '../core/tenant/operator-access';

// Demo sign-ins for each role (PLAN.md §9). Development only; the emails use the reserved .test domain.

export const DEMO_USERS = [
  {
    email: 'operator@feewise.test',
    name: 'Demo Operator',
    platformRole: 'OPERATOR' as const,
    schools: ['brookfield-academy', 'riverside-montessori'],
    role: null,
  },
  {
    email: 'proprietor@brookfield.test',
    name: 'Bola Adewale',
    platformRole: null,
    schools: ['brookfield-academy'],
    role: 'PROPRIETOR' as const,
  },
  {
    email: 'bursar@brookfield.test',
    name: 'Chinedu Eze',
    platformRole: null,
    schools: ['brookfield-academy'],
    role: 'BURSAR' as const,
  },
  {
    email: 'proprietor@riverside.test',
    name: 'Hauwa Bello',
    platformRole: null,
    schools: ['riverside-montessori'],
    role: 'PROPRIETOR' as const,
  },
  {
    email: 'bursar@riverside.test',
    name: 'Segun Ojo',
    platformRole: null,
    schools: ['riverside-montessori'],
    role: 'BURSAR' as const,
  },
];

/** Creates the demo users if missing and (re)links them to their schools; existing passwords are kept. */
export async function seedUsers(prisma: PrismaClient, password: string): Promise<number> {
  const passwordHash = await hashPassword(password);
  for (const demo of DEMO_USERS) {
    const user = await prisma.user.upsert({
      where: { email: demo.email },
      update: {},
      create: { email: demo.email, name: demo.name, platformRole: demo.platformRole, passwordHash },
    });
    for (const slug of demo.schools) {
      const school = await prisma.school.findUnique({ where: { slug }, select: { id: true } });
      if (!school) continue;
      if (demo.platformRole === 'OPERATOR') {
        // Demo access, approved for 30 days from each seed run.
        const access = {
          status: 'ACTIVE' as const,
          expiresAt: daysFrom(new Date(), 30),
          decidedAt: new Date(),
        };
        await prisma.operatorAssignment.upsert({
          where: { schoolId_userId: { schoolId: school.id, userId: user.id } },
          update: access,
          create: { schoolId: school.id, userId: user.id, ...access },
        });
      } else if (demo.role) {
        await prisma.schoolMembership.upsert({
          where: { schoolId_userId: { schoolId: school.id, userId: user.id } },
          update: { role: demo.role },
          create: { schoolId: school.id, userId: user.id, role: demo.role },
        });
      }
    }
  }
  return DEMO_USERS.length;
}
