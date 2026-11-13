import 'reflect-metadata';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { constants as osConstants, setPriority, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { statementToXlsx, type BrookfieldFixture } from '@feewise/fixtures';
import { formatPhone, type E164 } from '@feewise/shared';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseKey } from '../../src/core/crypto/field-cipher';
import { seedBrookfield } from '../../src/dev/seed-brookfield';
import { RIVERSIDE, seedRiverside } from '../../src/dev/seed-riverside';
import { DEMO_USERS, seedUsers } from '../../src/dev/seed-users';

// The built API, run as a child process against the test database: sign-in, every school route across schools,
// "delete everything", and the log-redaction check (PLAN.md §9). Its stdout and stderr are captured for the last.

const apiRoot = resolve(__dirname, '../..');
const PORT = 3999;
const base = `http://127.0.0.1:${PORT}/api`;
const PASSWORD = 'int-http-password-2026';
const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const storage = mkdtempSync(join(tmpdir(), 'feewise-http-'));

let child: ChildProcess;
let logs = '';
let fx: BrookfieldFixture;
const cookies = new Map<string, string>();

// ─── helpers ───

function newestMtime(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce((latest, entry) => {
    const path = join(dir, entry.name);
    return Math.max(latest, entry.isDirectory() ? newestMtime(path) : statSync(path).mtimeMs);
  }, 0);
}

/** Builds the API when the source is newer than dist, so the test always runs the code in front of it. */
function ensureBuilt(): void {
  let built = 0;
  try {
    built = statSync(join(apiRoot, 'dist/main.js')).mtimeMs;
  } catch {
    built = 0;
  }
  if (built < newestMtime(join(apiRoot, 'src'))) {
    execFileSync(
      process.execPath,
      [join(apiRoot, 'node_modules/@nestjs/cli/bin/nest.js'), 'build'],
      { cwd: apiRoot, stdio: 'pipe' },
    );
  }
}

async function request(
  email: string | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (email) headers.cookie = cookies.get(email) ?? '';
  let payload: FormData | string | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  return fetch(base + path, { method, headers, body: payload });
}

async function json<T>(email: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await request(email, method, path, body);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`);
  return (await res.json()) as T;
}

async function signIn(email: string): Promise<number> {
  const res = await request(null, 'POST', '/auth/login', { email, password: PASSWORD });
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  if (cookie) cookies.set(email, cookie);
  return res.status;
}

async function until<T>(
  what: string,
  fn: () => Promise<T | undefined>,
  timeoutMs = 240_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // A dropped poll is retried: with RUN_WORKER_IN_API, drawing a PDF blocks the API for a while.
    const value = await fn().catch(() => undefined);
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
}

type Route = { method: 'GET' | 'POST'; path: string };

function controllerFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? controllerFiles(join(dir, e.name))
      : e.name.endsWith('.controller.ts')
        ? [join(dir, e.name)]
        : [],
  );
}

/** Every route under schools/:schoolSlug, read from the controllers' own decorators. */
async function schoolRoutes(): Promise<Route[]> {
  const modules = (await Promise.all(
    controllerFiles(join(apiRoot, 'src/modules')).map((file) => import(file)),
  )) as Array<Record<string, unknown>>;
  const routes: Route[] = [];
  for (const exported of modules.flatMap((m) => Object.values(m))) {
    if (typeof exported !== 'function') continue;
    const prefix = Reflect.getMetadata('path', exported) as string | undefined;
    if (prefix === undefined || !prefix.startsWith('schools/:schoolSlug')) continue;
    const proto = exported.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor') continue;
      const handler = proto[name];
      const sub = Reflect.getMetadata('path', handler as object) as string | undefined;
      const method = Reflect.getMetadata('method', handler as object) as number | undefined;
      if (sub === undefined || method === undefined) continue;
      routes.push({
        method: method === 0 ? 'GET' : 'POST',
        path: [prefix, sub].filter((p) => p && p !== '/').join('/'),
      });
    }
  }
  return routes;
}

const fill = (path: string, values: Record<string, string>) =>
  '/' +
  path.replace(
    /:(\w+)/g,
    (_, name: string) => values[name] ?? '00000000-0000-4000-8000-000000000000',
  );

// ─── setup ───

beforeAll(async () => {
  ensureBuilt();
  const keys = {
    fieldKey: parseKey(process.env.FIELD_ENCRYPTION_KEY!, 'FIELD_ENCRYPTION_KEY'),
    hashKey: parseKey(process.env.PHONE_HASH_KEY!, 'PHONE_HASH_KEY'),
  };
  await prisma.school.deleteMany({ where: { slug: RIVERSIDE.slug } });
  await prisma.user.deleteMany({ where: { email: { in: DEMO_USERS.map((u) => u.email) } } });
  fx = (await seedBrookfield(prisma, keys, { reset: true })).fixture;
  await seedRiverside(prisma, keys);
  await seedUsers(prisma, PASSWORD);

  const redisUrl = new URL(process.env.REDIS_URL!);
  redisUrl.pathname = '/14';
  child = spawn(process.execPath, ['dist/main.js'], {
    cwd: apiRoot,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      LOG_LEVEL: 'debug',
      API_PORT: String(PORT),
      DATABASE_URL: process.env.DATABASE_URL_TEST,
      DATABASE_URL_APP: process.env.DATABASE_URL_APP_TEST,
      REDIS_URL: redisUrl.toString(),
      FILE_STORAGE_DIR: storage,
      RUN_WORKER_IN_API: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // On a small machine the API drawing a PDF can starve the test runner; let the runner come first.
  if (child.pid) setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL);
  child.stdout!.on('data', (chunk: Buffer) => (logs += chunk.toString('utf8')));
  child.stderr!.on('data', (chunk: Buffer) => (logs += chunk.toString('utf8')));
  await until(
    'the API to start',
    async () => ((await fetch(`${base}/health`).catch(() => null))?.ok ? true : undefined),
    300_000,
  );
}, 900_000);

afterAll(async () => {
  child?.kill();
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { schoolId: { not: null } },
        { action: { startsWith: 'auth.' } },
        { action: 'school.deleted' },
      ],
    },
  });
  await prisma.school.deleteMany({
    where: { slug: { in: ['brookfield-academy', RIVERSIDE.slug] } },
  });
  await prisma.user.deleteMany({ where: { email: { in: DEMO_USERS.map((u) => u.email) } } });
  await prisma.$disconnect();
  rmSync(storage, { recursive: true, force: true });
});

// ─── tests ───

const BF = 'brookfield-academy';
const RV = RIVERSIDE.slug;
const op = 'operator@feewise.test';
const bfOwner = 'proprietor@brookfield.test';
const bfBursar = 'bursar@brookfield.test';
const rvOwner = 'proprietor@riverside.test';
const rvBursar = 'bursar@riverside.test';

describe('sign-in', () => {
  it('signs in every demo user; anonymous requests are refused', async () => {
    for (const user of DEMO_USERS) expect(await signIn(user.email), user.email).toBe(200);
    expect((await request(null, 'GET', `/schools/${BF}/overview`)).status).toBe(401);
    expect(
      (await request(null, 'POST', '/auth/login', { email: bfBursar, password: 'wrong-password' }))
        .status,
    ).toBe(401);
  });
});

describe('the golden import, over HTTP as Brookfield’s bursar', () => {
  it('uploads, imports and matches September: 7 to confirm', async () => {
    const form = new FormData();
    form.append(
      'file',
      new Blob([await statementToXlsx(fx.school.name, fx.september)]),
      'september.xlsx',
    );
    const uploaded = await json<{ id: string; suggestedMapping: unknown }>(
      bfBursar,
      'POST',
      `/schools/${BF}/statements`,
      form,
    );
    await json(bfBursar, 'POST', `/schools/${BF}/statements/${uploaded.id}/confirm`, {
      mapping: uploaded.suggestedMapping,
      bankName: 'GTBank',
      remember: true,
    });
    await until('the import', async () =>
      (
        await json<{ status: string }>(
          bfBursar,
          'GET',
          `/schools/${BF}/statements/${uploaded.id}/status`,
        )
      ).status === 'DONE'
        ? true
        : undefined,
    );
    const overview = await until('matching', async () => {
      const o = await json<{ toConfirmCount: number; notCheckedCount: number }>(
        bfBursar,
        'GET',
        `/schools/${BF}/overview`,
      );
      return o.notCheckedCount === 0 && o.toConfirmCount > 0 ? o : undefined;
    });
    expect(overview.toConfirmCount).toBe(7);
  }, 600_000);

  it('makes the report and the spreadsheet', async () => {
    const report = await json<{ id: string }>(bfBursar, 'POST', `/schools/${BF}/reports`, {});
    await until('the report', async () =>
      (
        await json<{ status: string }>(
          bfBursar,
          'GET',
          `/schools/${BF}/reports/${report.id}/status`,
        )
      ).status === 'READY'
        ? true
        : undefined,
    );
    const pdf = await request(bfOwner, 'GET', `/schools/${BF}/reports/${report.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('cache-control')).toBe('no-store');
  }, 300_000);
});

describe('roles (PLAN.md §9)', () => {
  it('lets each role do only its own things', async () => {
    const transfers = await json<{ items: Array<{ id: string }> }>(
      bfBursar,
      'GET',
      `/schools/${BF}/transfers?status=TO_CONFIRM&page=1&pageSize=50`,
    );
    const transferId = transfers.items[0]!.id;
    expect(
      (
        await request(bfOwner, 'POST', `/schools/${BF}/transfers/${transferId}/decision`, {
          action: 'NOT_A_FEE',
          remember: false,
        })
      ).status,
    ).toBe(403);
    expect(
      (await request(bfOwner, 'POST', `/schools/${BF}/matching/run`, { fromScratch: false }))
        .status,
    ).toBe(403);
    expect((await request(bfBursar, 'GET', `/schools/${BF}/people`)).status).toBe(403);
    expect((await request(bfBursar, 'GET', `/schools/${BF}/audit`)).status).toBe(403);
    expect((await request(bfOwner, 'GET', `/schools/${BF}/audit`)).status).toBe(200);
    expect((await request(op, 'GET', `/schools/${BF}/audit`)).status).toBe(200);
    expect((await request(bfOwner, 'GET', `/schools/${BF}/people`)).status).toBe(200);
    expect(
      (
        await request(bfBursar, 'POST', `/schools/${BF}/delete-request`, {
          schoolName: 'Brookfield Academy',
        })
      ).status,
    ).toBe(403);
    // Setting up schools and importing student lists are the operator's (§9).
    expect((await request(null, 'POST', '/platform/schools', {})).status).toBe(401);
    expect((await request(bfOwner, 'POST', '/platform/schools', {})).status).toBe(403);
    expect((await request(op, 'POST', '/platform/schools', {})).status).toBe(400);
    expect((await request(bfOwner, 'GET', `/schools/${BF}/roster-imports`)).status).toBe(403);
    expect((await request(op, 'GET', `/schools/${BF}/roster-imports`)).status).toBe(200);
    // Cash and POS payments are the school's own records: proprietor and bursar, never Feewise operators.
    expect((await request(op, 'POST', `/schools/${BF}/manual-payments`, {})).status).toBe(403);
    expect((await request(bfBursar, 'POST', `/schools/${BF}/manual-payments`, {})).status).toBe(400);
    expect((await request(bfOwner, 'POST', `/schools/${BF}/manual-payments`, {})).status).toBe(400);
    // Running the year: setup is the proprietor's and operator's; student changes the bursar's too.
    expect((await request(bfBursar, 'GET', `/schools/${BF}/setup`)).status).toBe(403);
    expect((await request(bfOwner, 'GET', `/schools/${BF}/setup`)).status).toBe(200);
    expect(
      (
        await request(
          bfBursar,
          'POST',
          `/schools/${BF}/students/00000000-0000-4000-8000-000000000000/withdraw`,
        )
      ).status,
    ).toBe(404);
  });
});

describe('operators and the school’s data (PLAN.md §9)', () => {
  it('never gives an operator full phone numbers', async () => {
    const report = (
      await json<Array<{ id: string }>>(bfBursar, 'GET', `/schools/${BF}/reports`)
    )[0]!.id;
    expect((await request(op, 'GET', `/schools/${BF}/reports/${report}/xlsx`)).status).toBe(403);
    expect((await request(op, 'GET', `/schools/${BF}/reminders`)).status).toBe(403);
    expect((await request(bfOwner, 'GET', `/schools/${BF}/reports/${report}/xlsx`)).status).toBe(
      200,
    );
    expect((await request(bfBursar, 'GET', `/schools/${BF}/reminders`)).status).toBe(200);
  }, 120_000);

  it('shows the proprietor what operators did', async () => {
    const page = await json<{ items: Array<{ byOperator: boolean; actorName: string | null }> }>(
      bfOwner,
      'GET',
      `/schools/${BF}/audit?by=operator`,
    );
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((e) => e.byOperator && e.actorName === 'Demo Operator')).toBe(true);
  });

  it('lets the proprietor remove, and later approve, an operator, for a limited time', async () => {
    const operatorId = (await prisma.user.findUniqueOrThrow({ where: { email: op } })).id;
    const overview = () => request(op, 'GET', `/schools/${BF}/overview`);
    expect(
      (await request(bfBursar, 'POST', `/schools/${BF}/people/operators/${operatorId}/remove`))
        .status,
    ).toBe(403);
    expect(
      (await request(bfOwner, 'POST', `/schools/${BF}/people/operators/${operatorId}/remove`))
        .status,
    ).toBe(204);

    const refused = await overview();
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { message: string }).message).toContain(
      'removed your access',
    );
    const me = await json<{ schools: Array<{ slug: string; access?: { status: string } }> }>(
      op,
      'GET',
      '/auth/me',
    );
    expect(me.schools.find((s) => s.slug === BF)?.access?.status).toBe('REMOVED');

    // The operator asks again; an operator can't approve themselves.
    expect((await request(op, 'POST', `/platform/schools/${BF}/access-request`)).status).toBe(204);
    expect(
      (
        await request(op, 'POST', `/schools/${BF}/people/operators/${operatorId}/approve`, {
          days: 30,
        })
      ).status,
    ).toBe(403);
    const people = await json<{ operators: Array<{ userId: string; access: { status: string } }> }>(
      bfOwner,
      'GET',
      `/schools/${BF}/people`,
    );
    expect(people.operators.find((o) => o.userId === operatorId)?.access.status).toBe('PENDING');
    expect(
      (
        await request(bfOwner, 'POST', `/schools/${BF}/people/operators/${operatorId}/approve`, {
          days: 7,
        })
      ).status,
    ).toBe(204);
    expect((await overview()).status).toBe(200);

    // Access ends on its date.
    await prisma.operatorAssignment.updateMany({
      where: { userId: operatorId, school: { slug: BF } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const ended = await overview();
    expect(ended.status).toBe(403);
    expect(((await ended.json()) as { message: string }).message).toContain('has ended');

    const actions = (
      await prisma.auditLog.findMany({
        where: { entityId: operatorId, action: { startsWith: 'operator.' } },
      })
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'operator.access_remove',
        'operator.access_request',
        'operator.access_approve',
      ]),
    );
    await prisma.operatorAssignment.updateMany({
      where: { userId: operatorId, school: { slug: BF } },
      data: { expiresAt: new Date(Date.now() + 86_400_000) },
    });
  }, 120_000);
});

describe('one school can never reach another', () => {
  let routes: Route[] = [];
  beforeAll(async () => {
    routes = await schoolRoutes();
  });

  it('found every school route', () => {
    // 33 when this was written; a new route raises it and is covered by the checks below automatically.
    expect(routes.length).toBeGreaterThanOrEqual(33);
    expect(routes).toContainEqual({
      method: 'POST',
      path: 'schools/:schoolSlug/transfers/:transferId/decision',
    });
  });

  it('answers 404 to every Brookfield route for Riverside’s people, before anything else runs', async () => {
    for (const who of [rvBursar, rvOwner]) {
      for (const route of routes) {
        const res = await request(
          who,
          route.method,
          fill(route.path, { schoolSlug: BF }),
          route.method === 'POST' ? {} : undefined,
        );
        expect(res.status, `${who} ${route.method} ${route.path}`).toBe(404);
      }
    }
  }, 300_000);

  it('never serves or changes Brookfield’s records through Riverside’s URLs', async () => {
    const student = (
      await json<{ items: Array<{ id: string }> }>(
        bfBursar,
        'GET',
        `/schools/${BF}/students?page=1`,
      )
    ).items[0]!.id;
    const statement = (
      await json<Array<{ id: string }>>(bfBursar, 'GET', `/schools/${BF}/statements`)
    )[0]!.id;
    const transfer = (
      await json<{ items: Array<{ id: string }> }>(
        bfBursar,
        'GET',
        `/schools/${BF}/transfers?status=TO_CONFIRM&page=1&pageSize=50`,
      )
    ).items[0]!.id;
    const report = (
      await json<Array<{ id: string }>>(bfBursar, 'GET', `/schools/${BF}/reports`)
    )[0]!.id;
    const invite = await json<{ id: string }>(bfOwner, 'POST', `/schools/${BF}/people/invites`, {
      email: 'new.teacher@brookfield.test',
      role: 'BURSAR',
    });
    const bursarId = (await prisma.user.findUniqueOrThrow({ where: { email: bfBursar } })).id;
    const ids = {
      schoolSlug: RV,
      studentId: student,
      importId: statement,
      transferId: transfer,
      reportId: report,
      inviteId: invite.id,
      userId: bursarId,
    };

    for (const route of routes.filter(
      (r) => r.path.includes(':') && r.path.split(':').length > 2,
    )) {
      // An operator can use every route, so this covers the widest access.
      const res = await request(
        op,
        route.method,
        fill(route.path, ids),
        route.method === 'POST' ? { action: 'NOT_A_FEE', remember: false } : undefined,
      );
      expect(res.status, `${route.method} ${route.path}`).toBeGreaterThanOrEqual(400);
      expect(res.status, `${route.method} ${route.path}`).toBeLessThan(500);
    }

    const after = await json<{ items: Array<{ id: string }> }>(
      bfBursar,
      'GET',
      `/schools/${BF}/transfers?status=TO_CONFIRM&page=1&pageSize=50`,
    );
    expect(after.items.map((t) => t.id)).toContain(transfer);
    expect(await prisma.invite.findUniqueOrThrow({ where: { id: invite.id } })).toMatchObject({
      revokedAt: null,
    });
    expect(await prisma.schoolMembership.count({ where: { userId: bursarId } })).toBe(1);
  }, 300_000);
});

describe('delete everything', () => {
  it('deletes Riverside once its proprietor asks and an operator confirms', async () => {
    const riversideId = (await prisma.school.findUniqueOrThrow({ where: { slug: RV } })).id;
    expect(
      (await request(op, 'POST', `/schools/${RV}/delete`, { schoolName: 'Riverside Montessori' }))
        .status,
    ).toBe(409);
    expect(
      (
        await request(rvOwner, 'POST', `/schools/${RV}/delete-request`, {
          schoolName: 'Riverside Montessori',
        })
      ).status,
    ).toBe(200);
    expect(
      (await request(op, 'POST', `/schools/${RV}/delete`, { schoolName: 'Riverside Montessori' }))
        .status,
    ).toBe(202);
    await until('the deletion', async () =>
      (await prisma.school.findUnique({ where: { id: riversideId } })) ? undefined : true,
    );

    expect((await request(rvBursar, 'GET', '/auth/me')).status).toBe(401);
    expect(await signIn(rvBursar)).toBe(401);
    const me = await json<{ schools: Array<{ slug: string }> }>(op, 'GET', '/auth/me');
    expect(me.schools.map((s) => s.slug)).toEqual([BF]);
    const entry = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'school.deleted', entityId: riversideId },
    });
    expect(entry.meta).toMatchObject({ schoolName: 'Riverside Montessori' });
  }, 300_000);
});

describe('logs', () => {
  it('hold no names, phone numbers, narrations, emails or passwords', () => {
    expect(logs).toContain('request completed');
    expect(logs).toContain('statement import done');
    const phones = fx.guardians.flatMap((g) => [
      g.phone,
      formatPhone(g.phone as E164),
      g.phone.slice(1),
    ]);
    const forbidden = [
      ...fx.students.map((s) => `${s.firstName} ${s.lastName}`),
      ...fx.guardians.map((g) => g.fullName),
      ...phones,
      ...fx.september.rows.map((r) => r.remarks),
      ...DEMO_USERS.flatMap((u) => [u.email, u.name]),
      PASSWORD,
    ];
    const leaked = forbidden.filter((value) => logs.includes(value));
    expect(leaked).toEqual([]);
  });
});
