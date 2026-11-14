# CLAUDE.md: Feewise conventions

Feewise reconciles school-fee bank transfers for private schools in Nigeria. Read `PLAN.md` first: it holds scope, decisions and phase status.

## Working agreement
- Work **one phase at a time** (PLAN.md §11). At the end of a phase, summarise what changed, how to run it and what's next, then **stop and wait** for approval.
- Keep `PLAN.md` current. When a decision changes, add a row to the decisions log (§1) with the date and the reason.
- The dev machine is Windows + PowerShell + Docker Desktop. Scripts must be cross-platform: node scripts or `cross-env`, never bash-only.

## Repo layout
- `apps/api`: NestJS. `src/main.ts` (HTTP) and `src/worker.ts` (BullMQ). Shared infrastructure (env, logger, Prisma, Redis) lives in `src/core`, and features get one folder each in `src/modules/<name>`. The Prisma schema is `prisma/schema.prisma`.
- `apps/web`: React + Vite + Tailwind v4. Tokens are in `src/styles/tokens.css`, exposed as `fw-*` utilities in `src/styles/index.css`.
- `packages/matching`: **pure** engine. It must not import `@nestjs/*`, `@prisma/*`, `bullmq`, `fs`, `http`, or anything that touches I/O, the clock or randomness. ESLint enforces this, and its tsconfig has `"types": []`, so Node globals don't type-check.
- `packages/shared`: framework-free types, zod schemas and helpers (money, dates, phone). Web, API and matching all use it.
- `packages/fixtures`: deterministic Brookfield generator + answer key.
- `docker/dev.Dockerfile`: the dev image for the `app` compose profile.

**Package builds:** `packages/*` compile to CommonJS in `dist/`, which is what the API loads, so run `pnpm build:packages` after a fresh clone (`pnpm dev` and `pnpm typecheck` do it for you). The web app skips `dist` and aliases `@feewise/shared` to its TS source in `vite.config.ts` and `tsconfig.json`. Within packages, keep relative imports extensionless.

## Commands
```
pnpm install                              # also runs prisma generate
cp .env.example .env                      # (PowerShell: Copy-Item .env.example .env)
docker compose up -d                      # postgres, redis, minio
psql -U postgres -d feewise -f apps/api/prisma/roles.sql  # once, as a superuser: the restricted feewise_app role (RLS)
pnpm --filter @feewise/api db:migrate --name <what_changed>  # prisma migrate dev
pnpm db:seed                              # Brookfield + Riverside + demo users + sample September statement
pnpm db:reseed                            # delete Brookfield only, then seed it again
pnpm --filter @feewise/api ops <command>  # create-operator <email> <name> | assign-operator <email> <slug> | reset-password <email>
pnpm --filter @feewise/fixtures generate  # write statements, answer key, roster CSV to packages/fixtures/output
pnpm dev                                  # builds packages, then packages + api + worker + web with hot reload
pnpm dev:lite                             # low-memory: packages built once, api + web only (no worker, no package watchers)
docker compose --profile app up -d --build  # alternative: run packages/api/worker/web in containers too
pnpm test                                 # all Vitest suites
pnpm --filter @feewise/matching test      # engine only (incl. golden test)
pnpm lint && pnpm typecheck
```
URLs: web http://localhost:5173 · API http://localhost:3000/api/health · MinIO console http://localhost:9001.

Demo sign-ins (password `SEED_USER_PASSWORD` from `.env`): `operator@feewise.test` (both schools), `proprietor@brookfield.test`, `bursar@brookfield.test`, `proprietor@riverside.test`, `bursar@riverside.test`.

**This dev machine runs without Docker** (3.8 GB RAM is too little for Docker Desktop). Skip the `docker compose` lines. Postgres and Redis run natively, on the same ports and credentials as `.env.example`:
- PostgreSQL 16: Windows service `postgresql-x64-16`, starts automatically. Database and login are both `feewise` (password `feewise`, with `CREATEDB` for Prisma's shadow database). The restricted `feewise_app` role (password `feewise_app`) already exists. `psql` is at `C:\Program Files\PostgreSQL\16\bin\psql.exe`.
- Redis 7.4.11 (portable build from the `redis-windows` project): `C:\Users\HP\tools\redis`, config `feewise.conf` (localhost only, AOF on, 256 MB, `noeviction`). Starts at login from the Startup folder ("Feewise Redis"). To start it by hand, run `wscript C:\Users\HP\tools\redis\start-redis-hidden.vbs`. To check it, run `C:\Users\HP\tools\redis\redis-cli.exe ping`.
- No MinIO: uploads are stored encrypted on local disk in `.data/files` (`FILE_STORAGE_DIR`, git-ignored) via `LocalDiskBlobStore`. Production plugs an S3 backend into the same `BlobStore` interface.
- Queue jobs run inside the API when `RUN_WORKER_IN_API=true` (set in this machine's `.env`), so `pnpm dev:lite` imports statements without a separate worker. Drawing a report PDF then blocks the API for about 20 seconds, so other requests wait until it's done.
- The dev `DATABASE_URL` carries `connect_timeout=30&pool_timeout=30`: under memory pressure Postgres can be slow to accept connections.
- Use **`pnpm dev:lite`**, not `pnpm dev`. The full dev command runs seven Node processes and runs this machine out of memory. After editing `packages/*`, rerun `pnpm build:packages`. To try the worker, run `pnpm --filter @feewise/api dev:worker` on its own.
- Package installs fail on the office network: a FortiGate firewall re-signs HTTPS with a CA that isn't installed. Use another network for `pnpm install` until IT provides the CA (then set `NODE_EXTRA_CA_CERTS`). Never turn off `strict-ssl`.
After a dependency change, rebuild the dev image and renew its node_modules volumes: `docker compose --profile app up -d --build -V`.
Update this block whenever a script changes.

## Money
- Money is **integer kobo** everywhere: `type Kobo = number & { __brand: 'Kobo' }`. Variables and fields end in `Kobo` (`amountKobo`, `balanceKobo`).
- DB columns are Postgres `bigint`. Convert at the repository boundary with `toKobo()` / `fromDbKobo()` and never pass a `bigint` around the app.
- Never use floats for money. Parse strings with `parseNairaToKobo("1,234.50")` (string arithmetic). Never call `parseFloat` / `Number()` on amounts.
- Percentages: compute with integers, round once at display time.
- Splitting money across children uses `splitKobo(total, weights)` (largest-remainder), so parts always sum to the total.
- Display only through `formatNaira(kobo, { kobo?: boolean, compact?: boolean })`.

## Dates and time
- Timezone is always **Africa/Lagos** (UTC+1, no DST). Business dates (value date, term dates, as-of) are Postgres `date` / `LocalDate` strings `YYYY-MM-DD`. Instants are `timestamptz` and stored in UTC.
- Use the helpers in `packages/shared/src/dates.ts` only. Never call `new Date()` for "today" outside them, and **never** inside `packages/matching`: pass the dates in.

## Phones
- Store numbers as E.164 (`+2348031234417`), encrypted at field level. Display as `0803 123 4417`. Mask with `maskPhone()` → `0803 *** 4417` in PDFs and any list a role doesn't strictly need.

## Naming
- TypeScript: `camelCase` variables, `PascalCase` types/classes, `SCREAMING_SNAKE` enum members. Files are `kebab-case.ts`. React components are `PascalCase.tsx`.
- Prisma models use `PascalCase` singular. Map tables to `snake_case` plural (`@@map("transactions")`) and columns to `snake_case`.
- Code words → UI words (code may use the left column, the UI never does):
  | Code | UI |
  |---|---|
  | credit / transaction | transfer, payment |
  | `NEEDS_CONFIRMATION` | to confirm |
  | allocation | payment applied to |
  | debtor / outstanding balance | still owes / balance |
  | `PayerAlias` | remembered payer |
  | enrolment | (not shown; say "student" and "class") |

## Matching rules (invariants: never break these)
- Nothing uncertain is ever auto-credited. A credit with any flag has **zero allocations** until a person decides.
- The engine never marks anything "not a fee" or "duplicate". It only suggests, and a person decides.
- Decisions made by people (`CONFIRMED`, `NOT_A_FEE`, `DUPLICATE`) are never changed by a re-run.
- Every outcome has `confidence` and `reasons[]` as codes + params. User-facing sentences come from `reasonText()` / `whatToCheck()` in one place.
- The allocations for a transaction sum exactly to its amount (any remainder → overpayment credit).
- Bump `ENGINE_VERSION` whenever scoring or thresholds change, and record why in PLAN.md.

## Testing
- Vitest everywhere. Write tests **before** the implementation for every matching rule, flag, and money/date helper.
- One test file per rule: `packages/matching/test/rules/<rule>.test.ts`. Include positive and negative cases, using small hand-built inputs (builders in `test/builders.ts`), not the full fixture.
- Property tests (fast-check) for the engine invariants above and for `splitKobo`.
- The golden test (`test/golden/brookfield.test.ts`) must stay green: 240/247 auto-matched, exactly the 7 answer-key credits flagged, none of them allocated. Never edit the answer key to make the engine pass. Fix the engine, or change the fixture deliberately and log it in PLAN.md.
- API: integration tests against a real Postgres, in `apps/api/test/integration/*.int.ts`. Run them with `pnpm --filter @feewise/api test:int`, which migrates `DATABASE_URL_TEST` (a `*_test` database) first. Testcontainers needs Docker, which this machine doesn't have. Each test file creates and deletes its own schools (slug prefix `int-`). `http.int.ts` runs the built API against the test database: it tries every school route from another school (found from the controllers, so new routes are covered automatically) and checks the captured logs hold no personal data.
- Fixtures are deterministic. Use a seeded PRNG, never `Math.random()`.

## Multi-tenancy
- Every school-owned table has `schoolId`. Reach data only through the tenant-scoped Prisma client (`@Inject(TENANT_DB) db: TenantDb`, in `src/core/tenant/tenant-db.ts`). The raw `PrismaService` is allowed only in migrations, seed, `SchoolAccessGuard`, audit, auth (accounts, invites), creating a school (`platform` module), the `ops` command, reading names/emails of people, the audit-log viewer, and the purge and retention jobs.
- Never take `schoolId` from the request body. Routes live under `schools/:schoolSlug`, and controllers use `@SchoolScoped()`. The guard resolves the slug, checks the signed-in user's membership (or an operator's assignment), and puts `schoolId` and `role` in the request context (`src/core/request-context.ts`). A school someone can't use answers 404.
- Every route says who may use it: all roles by default, narrowed with `@Allow('OPERATOR', 'BURSAR')` per the §9 table. Mirror it in `apps/web/src/lib/permissions.ts`.
- **Operators work only with the school's consent.** Their access is an `OperatorAssignment` the proprietor approves for 7 or 30 days (`operatorAccess()` in `src/core/tenant/operator-access.ts`). Never show an operator a full phone number: routes that do (who-owes spreadsheet, reminders) are `@Allow('PROPRIETOR', 'BURSAR')`.
- Scoped-client rules:
  - Creates pass `schoolId: requireSchoolId()`, because Prisma's types require it. A different school is refused.
  - Use unchecked inputs (`familyId: x`, not `family: { connect }`) and no nested writes.
  - **Await queries inside the request.** Prisma queries are lazy, and one awaited outside the context fails closed with `TenantViolation`.
  - Interactive transactions go through `tenantTransaction(db, async (tx) => ...)`, never `db.$transaction(async ...)`: it sets `app.school_id` for row-level security.
  - No `$queryRaw` through the scoped client.
- **Row-level security** is the backstop: the scoped client connects as `feewise_app` (`DATABASE_URL_APP`), and Postgres refuses other schools' rows. A new school-owned table needs `ENABLE ROW LEVEL SECURITY`, grants and a `school_isolation` policy in its migration; `rls.int.ts` fails until it has them.
- Worker jobs wrap their work in `runWithContext({ ... schoolId })`, with the school ID taken from the job payload.

## Personal data (NDPA 2023)
- **Never log personal data**: no names, phones, narrations, sender names, amounts tied to a person, or file contents. Log IDs, counts and codes only, e.g. `logger.info({ importId, credits: 247 }, 'import done')`. Never log whole objects, request bodies or Prisma errors verbatim.
- BullMQ job payloads carry IDs only.
- Uploaded files go through `FileStore.put()` (encrypted) and nothing else. Never write uploads to disk unencrypted, not even temp files: parse from buffers (Multer runs with memory storage).
- Unexpected errors go through `SafeErrorsFilter`, which logs type and code only. Never log `error.message` yourself; log `{ err }` and let the serializer strip it.
- Screens that poll use endpoints without personal data (e.g. `statements/:id/status`), so polling doesn't flood the audit log.
- Every view of sensitive data (student detail, debtor list download, report download, statement view) and every change writes an `AuditLog` entry through `audit.record()`.
- Seed and fixture data is made up. Never commit real school, parent or bank data.

## UI
- Plain English, warm and calm. No jargon (see the table above). Write in sentences: "Confirm 7 transfers to finish September."
- Mobile first: body 17px, tap targets ≥ 44px, tables become cards under 640px.
- Colours and fonts only via the tokens in `apps/web/src/styles/tokens.css` (PLAN.md §10). Amber fill `#C77D1A` is never used for text; use `--fw-amber-text`.
- Money uses tabular figures and is right-aligned in tables.

## Code style
- Run `pnpm format` (Prettier, 100 columns) before committing.
- TypeScript `strict`, no `any` (use `unknown` + zod). Validate every API input with the zod schemas in `packages/shared`.
- Keep comments sparse. Explain *why*, not what.
- Prisma migrations: always `prisma migrate dev --name <what_changed>`. Never edit an applied migration.
