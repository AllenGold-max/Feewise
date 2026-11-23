# Feewise: Build Plan

Feewise reconciles school-fee bank transfers against student lists for private schools in Nigeria.
This file is the source of truth for scope, design and phase status. Update it whenever a decision changes.

**Status:** **Phase 10 done (2026-11-14), waiting for review.** The demo opens with a Brookfield statement, accepts drag-and-drop uploads, and lets bursars and proprietors record cash, POS or other payments. V1 is complete; V2 (expenses first) is planned in §13.

---

## 1. Decisions log

| Date | Decision | Why |
|---|---|---|
| 2026-10-17 | Students can carry an **opening balance** (arrears) into a term, imported or carried forward | Arrears are common, and the matcher must recognise "fee + arrears" amounts |
| 2026-10-17 | Fee schedule = **base fee per class per term + optional fee items** (e.g. bus, feeding) per student − discounts | Real schools bill extras separately, and amounts must be matched with or without them |
| 2026-10-17 | **Operators, proprietors and bursars all log in** in v1. Email + password, invite links, OTP later | Bursars confirm transfers in the app, and proprietors read the summary there |
| 2026-10-17 | Product name **Feewise** | Was [BRAND] in the brief |
| 2026-10-17 | Acceptance = **240 of 247 credits auto-matched (97.2%)**, with exactly the 7 seeded tricky credits flagged | 7 tricky cases on a 247-credit statement give exactly the brief's ~97% |
| 2026-10-17 | The engine **never decides "not a fee"** on its own. It only suggests it, and a person marks it | Keeps "nothing uncertain is credited or dismissed automatically" |
| 2026-10-17 | A transfer that covers several children but doesn't equal an exact combination of their fees or balances is **always flagged** | How to split a short payment is the school's call |
| 2026-10-17 | Weak identity (first name only, payer not on the parent list, surname shared by several families) is **never enough** to auto-credit, however well the amount fits | Avoids crediting the wrong child |
| 2026-10-19 | `packages/*` compile to **CommonJS `dist/`** for the API. The web app aliases them to TS source | Nest is happiest on CJS, and Vite needs ESM source. One build step is simpler than dual builds |
| 2026-10-19 | Docker Compose: postgres/redis/minio start by default. packages/api/worker/web sit behind the **`app` profile** | Fast host dev with `pnpm dev`, plus a full-container option. Ports bind to 127.0.0.1 only |
| 2026-10-19 | In dev, the worker compiles to `dist-worker/` | Two Nest watchers sharing `dist/` would overwrite each other |
| 2026-10-19 | Fee items link to classes through a **`FeeItemClass` join table**, not a `classIds[]` array | Foreign-key integrity, and the join table can carry `schoolId` |
| 2026-10-19 | `Discount` uses `percentBps` (5000 = 50%) **or** `amountKobo`, by kind | Keeps percentages integer and avoids one overloaded `value` column |
| 2026-10-19 | Guardian phone stored as ciphertext (`phoneEncrypted`) plus a keyed HMAC (`phoneHash`) | Field-level encryption, while still being able to find siblings by a shared phone |
| 2026-10-19 | `AuditLog` has **no foreign keys** | Entries must survive "delete everything" and user deletion |
| 2026-10-19 | School-owned rows **cascade from `School`**. Links between them use **NO ACTION** | A purge is one `DELETE`, yet an enrolment with payments can't be deleted by accident |
| 2026-10-19 | Prisma client uses `errorFormat: 'minimal'`, and the HTTP logger keeps path, method and status only | Prisma error text and query strings can carry personal data |
| 2026-10-21 | The dev machine runs **without Docker**: native PostgreSQL 16 (Windows service) + portable Redis 7.4.11 (`redis-windows` build). `docker-compose.yml` stays for other machines and servers | The laptop has 3.8 GB RAM, so Docker Desktop's VM wouldn't start. Memurai's MSI failed on this machine (custom actions denied a temp folder) |
| 2026-10-21 | **Discount rules:** percentage discounts apply to the class fee only (not bus or feeding), add together and are capped at the class fee. Fixed discounts then come off term charges, which never go below ₦0. Discounts never reduce arrears carried in | The usual school practice: a scholarship covers tuition, not optional services. Easy to change in `expectedForEnrolment` if a school differs |
| 2026-10-21 | Display rounding: whole naira round half away from zero (`₦185,000.50` → `₦185,001`). Compact form is 1 decimal from ₦1m (`₦13.4m`, `₦1.3bn`). Percentages round to whole numbers at display | Matches how bursars read amounts. Totals are always computed in kobo first |
| 2026-10-21 | API integration tests use a local **`feewise_test`** database, not Testcontainers | No Docker on the dev machine. The global setup refuses any DB whose name doesn't end in `_test` |
| 2026-10-21 | Scoped client: creates pass `schoolId` explicitly (checked against the context), with stamping as a safety net. Queries awaited outside the request context fail closed | Prisma query extensions can't change input types. Prisma queries are lazy, so the school is read when the query runs |
| 2026-10-21 | Brookfield credit mix changed from ~160 direct / ~55 instalments / ~25 siblings to **128 / 87 / 25** (still 247, still 240 + 7) | With 236 students, the old mix meant almost everyone paid in full in September, leaving no realistic debtor list. Now 40 students are part-paid and 15 have paid nothing |
| 2026-10-21 | Sept MUMMY TOBI credit is **half** Tobi's fee. October's MUMMY TOBI pays the exact rest | So the October learning demo is a clean exact-balance match through the remembered payer, not an overpayment |
| 2026-10-21 | Field-level encryption moved into Phase 1 | The seed stores guardian phones, and CLAUDE.md never allows them in plain text. File encryption (FileStore) stays in Phase 2 |
| 2026-10-21 | Phase 1 pages show guardian **names, not phone numbers** | Showing a phone (even masked) is a sensitive view that must be audit-logged, and `audit.record()` doesn't exist yet. Phones appear once audit is in place |
| 2026-10-22 | Development file storage is **encrypted files on local disk** (`.data/`, git-ignored) behind a `BlobStore` interface. No MinIO on this laptop | Saves RAM and a download. An S3/MinIO backend implements the same interface for production; only ciphertext ever reaches either |
| 2026-10-22 | In development the BullMQ processors can run **inside the API process** (`RUN_WORKER_IN_API=true`) | Keeps `pnpm dev:lite` to one Node process for the API on a 3.8 GB machine. Production runs the worker separately |
| 2026-10-22 | `SafeErrorsFilter` replaces Nest's default error handler, and the error serializer keeps stack frames only | The live run showed Nest's handler logging Prisma's multi-line message. Messages can carry personal data |
| 2026-10-22 | A remembered statement layout re-checks its **date format** against each new file | One bank's XLSX and CSV exports share columns but write dates differently. The bursar shouldn't have to notice |
| 2026-10-22 | Dev `DATABASE_URL` uses `connect_timeout=30&pool_timeout=30` | Under memory pressure this laptop can take more than Prisma's default 10 s to open a connection |
| 2026-10-24 | Undoing a decision deletes the remembered payers learned from it, and re-matches what's open. Auto-matches made *because* of that decision are not reverted | Undo is for "I clicked the wrong thing". Unwinding knock-on matches would surprise people; they show up in the next re-match if no longer valid |
| 2026-10-24 | Remembered payers: the sender when it has at least two real name parts, and "Mummy X" phrases only when one child was chosen. Nothing across families | "ADEBAYO M A" and cash deposits teach nothing safe. A family-level payer still needs the amount to say which child |
| 2026-10-24 | **ENGINE_VERSION 1.2.0**: the duplicate check only looks back in time (value date, time, ID), including at credits decided in earlier runs | Found while building Phase 4: once a bursar marks the 2-minute repeat as a duplicate, a re-match from scratch flagged the *original* against that later repeat |
| 2026-10-23 | **ENGINE_VERSION 1.1.0**: auto-match confidence adds +10 when the amount is exact (balance, fee without extras, siblings' total). Decisions and thresholds unchanged | A listed parent paying exactly both children's fees showed as "Possible" (identity 80 alone). The exact amount corroborates it. A parent's unnamed part payment stays "Possible" |
| 2026-10-23 | **ENGINE_VERSION 1.0.0**: first engine. Golden test: 240/247 auto-matched, each to exactly the answer key's students, amounts and method; exactly the 7 tricky credits flagged | PLAN.md §6 |
| 2026-10-23 | **Student-list (roster) import deferred** until before the first real school is onboarded. Phase 3 starts now | Nothing in Phases 3–5 needs it (Brookfield is seeded). It needs its own sibling-confirmation screen |
| 2026-10-21 | Host Node is **24 LTS** (winget's current LTS). `engines` stays `>=22.12` | Works with the code as written. The Docker dev image can move to Node 24 when it's next touched |
| 2026-10-23 | **Report PDF is drawn with `@react-pdf/renderer`**, not Playwright + Chromium. Body text uses the full Inter font (`inter-ui`), titles Fraunces (`@fontsource`) | Chromium is a ~150 MB download and needs too much memory for the 3.8 GB dev laptop. react-pdf is pure JavaScript, runs on any server and gives the same A4 layout. Charts are drawn as plain boxes, so nothing depends on a browser. Inter’s web subsets split ₦ from the digits, and falling back between them embedded a fresh font copy for every amount (150 copies in the Brookfield report); the full font avoids that and also covers Yoruba and Igbo accented letters |
| 2026-10-23 | Each report keeps a **snapshot** (JSON) of every figure it shows. The PDF, the XLSX and the report screen all read the snapshot | A report must not change after it's made, even when later transfers arrive. Regenerating gives a new report |
| 2026-10-24 | **Sessions are opaque tokens in an httpOnly cookie**, stored in Redis as a SHA-256 hash, with a 12h idle and 7-day absolute timeout. No JWTs | Revocable at once (sign-out, removal, delete-everything), and a copy of Redis can't be replayed as cookies |
| 2026-10-24 | **Postgres row-level security through a second role.** The school-scoped client connects as `feewise_app` (created by `prisma/roles.sql`, run once as a superuser) and every query runs in a transaction that sets `app.school_id`. Interactive transactions use `tenantTransaction()`. The owner role keeps migrations, the seed, auth, audit and the purge job | Policies apply to a role that doesn't own the tables, so the platform client keeps working without FORCE. `feewise_app` has no access to `users` or `audit_logs` at all |
| 2026-10-24 | **Operators reach only the schools they're assigned to.** Assignments are made by the Feewise team (the seed, for now); there's no screen for them in v1 | Least privilege across schools. A screen can come with the first real operator team |
| 2026-10-24 | **Delete everything takes two people**: the proprietor asks by typing the school's name, an assigned operator confirms by typing it again. Accounts that belonged only to that school are deleted too; the audit trail stays | Matches the §9 table (operator ✅ with proprietor confirmation, proprietor "request") and guards against one mistaken click |
| 2026-10-24 | **Invites are links shown to whoever invites**, not emails Feewise sends. Forgotten passwords are handled by a new invite | No email provider yet; the link is shown once and works once, for 72h. Self-service password reset can come with email |
| 2026-10-24 | **Retention starts at import**: a statement file's delete date is set to the term's end + 365 days when its import finishes; a daily job (03:00 Lagos) deletes due files | There's no "close term" action yet, and the term's end date is known up front (§2.6) |
| 2026-10-25 | **Phase 7 added: onboarding.** Operators set up a school on a "New school" screen (term, classes, fees, extras, payment details, proprietor invite) and import its student list; a small `ops` command creates operator accounts, assigns operators and resets passwords | Requested so a real school can be set up without touching the database. Operator accounts stay off-screen on purpose: they're Feewise staff |
| 2026-10-25 | **Student lists match existing students** by the school's student ID, or without one by the same name in the same class this term, and update them instead of adding them twice. Families come from a family-code column, or from a shared parent's phone if the operator agrees | Re-importing a corrected list is the normal way to fix one. PLAN.md §5 asks for siblings to be suggested and confirmed, not silently merged |
| 2026-10-25 | **Unknown classes in a student list are left out with a clear list**, not created on the fly | A class needs a fee; a typo ("Primary 9") shouldn't become a free class |
| 2026-10-25 | **People can change their own password** (signing out their other devices); the `ops reset-password` command covers someone locked out until email exists | Operators get a one-time password from the command and must be able to replace it |
| 2026-10-26 | **Operators need the school's consent, for a limited time** (Phase 8, options A–D): proprietors see the audit log with an operator filter; approve operator requests for 7 or 30 days, decline them, or remove access; access ends on its own; operators never see full phone numbers (no who-owes spreadsheet or reminders) | Under NDPA 2023 the school is the data controller and Feewise its processor. Operators keep names, masked phones and payments, which they need to fix matching |
| 2026-10-26 | A new school's creating operator gets **30 days of onboarding access** without approval, and `ops assign-operator` does the same while a school has no proprietor | There's nobody to approve it yet; once a proprietor has joined, they decide |
| 2026-10-26 | Operators assigned before Phase 8 were given **30 days of active access** by the migration | So nobody is locked out the moment approvals start; the proprietor decides after that |
| 2026-10-26 | **Starting the next term carries each student's exact balance** (expected minus paid: arrears if positive, credit if negative) into the new term's opening balance, with their extras and scholarships; fees and extras are copied | Arrears and credit already live in the opening balance (§4), so the next term needs nothing new. Copying fees keeps the start one click; they can be changed straight after |
| 2026-10-26 | **At a new session every class moves up one by default**, the school can change any (a class that repeats), and the top class is marked as finished (`GRADUATED`); a leaver's balance stays on the old term | Promotion is how Nigerian schools move between sessions. What a leaver owes stays visible on the term they owed it in, rather than following them nowhere |
| 2026-10-26 | **Starting the next term is refused while transfers wait to be confirmed**, unless the school ticks "carry the balances forward anyway" | An unconfirmed payment isn't counted, so its child's balance would be carried too high |
| 2026-10-26 | A statement uploaded after the next term has started belongs to the new term, even for payments dated in the old one | The old term's balances were carried forward, so a late payment correctly reduces the carried arrears |
| 2026-10-26 | **V2 planned** (§13): expenses and income against expenses is the major upgrade; then dedicated account numbers, payment links, automatic reminders, receipts, email, bank feeds, payment plans, school groups and a parent portal | Agreed with the product owner after Phase 8 |
| 2026-11-14 | The Brookfield demo seed adds the September statement only when its open term has no statement imports or payments; bursars and proprietors can record cash, POS or other payments directly against students | A useful first login should have realistic data, while an idempotent seed must never mix fixture data into school activity |
| 2026-11-23 | V2 starts with a clearer proprietor financial overview, followed by expenses, income and account reconciliation | Owners need to see expected fees, confirmed receipts, payments awaiting review and balances separately, then reconcile money in and out without treating expected fees as cash |

## 2. Assumptions to check (not blocking; defaults shown)

1. **Overpayments**: the extra stays on the student as a credit balance, shown as "In credit" and left out of "still owed". The transfer itself is flagged only if it is more than the balance and also doesn't equal the full term fee.
2. **XLSX debtor list shows full phone numbers** (class teachers need to call parents). Only proprietors, bursars and operators can download it, and every download is audit-logged. The PDF masks numbers.
3. **Duplicate window**: same sender + same amount within 10 minutes. If a bank's statement has no times, it becomes the same day, and the flag says so.
4. **"Bus" as a non-fee word** applies only to schools that don't bill bus as a fee item. The list of non-fee words is per school and starts from defaults.
5. **Hosting / data residency**: not decided. Everything runs in Docker and uses S3-compatible storage, so it can go on a Nigerian host or a cloud region later.
6. **Retention**: uploaded statement files are deleted 12 months after the term closes (setting per school). Parsed transactions are kept until the school is deleted.
7. **Instalments from a parent with several children** that don't fit any one child are flagged ("Which child is this for?"). A per-school option to split them across the children by share of fees is left for later.
8. **Next report date** defaults to 14 days after the as-of date and can be changed when the report is generated.

## 3. Architecture

A modular monolith in one pnpm workspace. The API and the worker are two entry points into the same NestJS codebase.

```
feewise/
├─ apps/
│  ├─ api/                 NestJS. HTTP entry (main.ts) + BullMQ worker entry (worker.ts)
│  │  ├─ prisma/           schema.prisma, migrations, seed.ts
│  │  └─ src/modules/      schools, terms, roster, fees, statements, matching,
│  │                       review, reports, files, audit, auth, privacy
│  └─ web/                 React + Vite + TS. React Router, TanStack Query, Tailwind with design tokens
├─ packages/
│  ├─ matching/            Pure TS engine. Imports nothing from Nest/Prisma/Node I/O
│  ├─ shared/              Types, zod schemas, money/date/phone helpers. Framework-free
│  └─ fixtures/            Deterministic Brookfield Academy generator + answer key
├─ docker-compose.yml      postgres, redis, minio, api, worker, web
└─ PLAN.md, CLAUDE.md
```

**Runtime:** Node 22 LTS, pnpm 9, TypeScript strict, NestJS 11, Prisma 6, BullMQ, PostgreSQL 16, Redis 7, MinIO (S3 API).

**Libraries:** zod for validation, shared between web and API. papaparse for CSV. exceljs to read and write XLSX. @react-pdf/renderer (in the worker) for the report PDF, with the full Inter font from `inter-ui`. argon2 for passwords. pino with redaction for logs. Vitest + fast-check for tests. Testcontainers for API integration tests.

**Queues (BullMQ):** `import-statement`, `import-roster`, `match-term`, `generate-report`, `purge-school`. Jobs carry IDs only, never personal data.

**Request context:** every request and job runs inside an `AsyncLocalStorage` context `{ userId, schoolId, role }`. Until Phase 6, a dev-only stub fills it. Phase 6 replaces the stub with real sessions. Code reads the context from day one, so tenancy is never retrofitted.

## 4. Data model (Prisma, summarised)

Every school-owned table has `schoolId` and an index that starts with it. Money is `BigInt` kobo in the DB and becomes a `Kobo` number in the app. Business dates are Postgres `date`, and instants are `timestamptz`.

**Tenancy and people**
- `School` (name, slug, settings JSON: non-fee words, duplicate window, reminder template, bank details for reminders)
- `User` (email, passwordHash, name, platformRole `OPERATOR | null`)
- `SchoolMembership` (userId, schoolId, role `PROPRIETOR | BURSAR`). Operators see the schools they are assigned to through `OperatorAssignment`.

**Calendar and roster**
- `Term` (schoolId, session "2026/2027", name `FIRST|SECOND|THIRD`, startsOn, endsOn, status `OPEN|CLOSED`)
- `SchoolClass` (name "Nursery 2", code "NUR2", aliases ["NUR 2","N2","NURSERY TWO"], sortOrder)
- `Family` (displayName). Sibling links = students sharing a family.
- `Guardian` (familyId, fullName, relationship, phoneEncrypted (E.164, field-level encryption), phoneHash (keyed HMAC for sibling lookup), email?)
- `RosterImport` (termId, fileId, mappingId, status, counts, skippedRows): like `StatementImport`, for student lists
- `Student` (firstName, middleName?, lastName, knownAs[] for nicknames given by the school, externalId?, familyId, status `ACTIVE|WITHDRAWN`)
- `Enrolment` (studentId, termId, classId, openingBalanceKobo). This is the student-term row that balances hang off.

**Fees**
- `ClassFee` (termId, classId, amountKobo): the base fee
- `FeeItem` (termId, name, amountKobo): optional extras, offered to classes via `FeeItemClass` (feeItemId, classId)
- `EnrolmentFeeItem` (enrolmentId, feeItemId)
- `Discount` (enrolmentId, kind `PERCENT|FIXED`, percentBps | amountKobo, reason `SCHOLARSHIP|SIBLING|STAFF|OTHER`, note)
- Expected for a term = opening balance + base + chosen items − discounts. One pure function (`expectedForEnrolment` in `packages/shared`) computes it, and every caller uses that function.

**Statements**
- `BankAccount` (bankName, accountNameMasked, last4)
- `StoredFile` (storageKey, wrappedDataKey, iv, sha256, mime, size, purpose, deleteAfter)
- `ColumnMapping` (schoolId, bankName, headerSignature, mapping JSON, dateFormat, headerRowIndex, lastUsedAt)
- `StatementImport` (termId, bankAccountId, fileId, status, periodStart, periodEnd, creditsCount, skippedRows JSON (reasons only), mappingId)
- `Transaction` (importId, postedAt timestamptz, valueDate, amountKobo, narration, senderName?, reference?, channel `TRANSFER|CASH|POS|OTHER`, fingerprint unique per school so overlapping statements don't double-import). **Credits only**: debit rows are counted and dropped at import (data minimisation).

**Matching**
- `MatchRun` (termId, engineVersion, startedAt, finishedAt, stats JSON)
- `TransactionOutcome` (transactionId unique, status `AUTO_MATCHED | CONFIRMED | NEEDS_CONFIRMATION | NOT_A_FEE | DUPLICATE`, method `DIRECT|INSTALMENT|SIBLING`, viaRule bool, confidence 0–100, reasons JSON, flags JSON, suggestion JSON, decidedBy?, decidedAt?, matchRunId)
- `Allocation` (transactionId, enrolmentId, amountKobo). Exists only for AUTO_MATCHED or CONFIRMED. The allocations for a transaction sum to its amount, and any remainder is recorded as an overpayment credit.
- `PayerAlias` (schoolId, kind `SENDER|NARRATION_PHRASE`, normalisedText, familyId, studentId?, createdBy, sourceTransactionId)

**Reports and audit**
- `Report` (termId, asOf, statementPeriod, snapshot JSON, pdfFileId, xlsxFileId, nextReportOn, generatedBy)
- `AuditLog` (schoolId?, actorUserId, action, entityType, entityId, at, requestId, meta JSON with no personal data). Append-only: the app's DB role has no UPDATE/DELETE on it.

Balances are **derived** (expected − Σ allocations), with a SQL view for reporting. No balance column is stored, so balances can't drift.

## 5. Statement & roster importer

```
file ─▶ Parser (by type) ─▶ RawTable{headers, rows} ─▶ ColumnMapper ─▶ NormalisedRow[] ─▶ validate ─▶ persist
         CsvParser                                       (saved per school+bank,
         XlsxParser                                       keyed by header signature)
         PdfParser (later, same interface)
```

- `StatementParser` interface: `canParse(meta)`, `parse(buffer): Promise<RawTable>`. A future PDF parser implements the same interface and is registered alongside the others. Nothing downstream changes.
- **Header detection**: bank exports have rows above the header (account name, period). The importer scans the first 30 rows for the row that best matches known header words.
- **Mapping step (UI)**: suggests a saved mapping when the header signature matches. Columns: date, (credit + debit) *or* (amount + type), narration, sender (optional), reference (optional), balance (optional, used as a sanity check). Shows a 20-row preview with parsed values, plus a plain-English count of skipped rows with reasons ("3 rows had no date").
- **Amount parsing** from strings (`"1,234.50"` → `123450`) uses string arithmetic and never `parseFloat`.
- **Sender extraction**: when there's no sender column, per-bank narration patterns (`TRF FROM X /`, `NIP/X/`, `MOB TRF X`, …) with a generic fallback. These live in `packages/matching/src/normalise/` so they're unit-tested.
- **Roster import** uses the same parser + mapper for the student list. Columns: student name(s), class, guardian name(s), phone(s), optional student ID, optional family code, optional opening balance, optional fee items. Without a family code, siblings are *suggested* by shared guardian phone, and the operator confirms them.
- Uploaded files are encrypted before storage (see §9). Parsing happens in the worker.

## 6. Matching engine (`packages/matching`)

**Contract:** one pure, deterministic function.

```ts
reconcile(input: ReconcileInput, options: EngineOptions): ReconcileResult
// input: classes, students (names, knownAs, familyId, classId, externalId,
//        expectedKobo, fee components, alreadyAllocatedKobo), families + guardian names,
//        payer aliases, school settings (non-fee words, duplicate window),
//        credits to decide, credits already decided (for duplicates/balances)
// result: one Outcome per credit + engineVersion
```

The engine works through credits **in date/time order** and updates each student's running balance as it auto-matches, so instalments are judged against the correct balance. No clock, no randomness, no I/O. The same input always gives the same output.

**Pipeline per credit**

1. **Normalise**: uppercase, strip bank boilerplate and references, split into tokens, detect cash deposits, extract sender, find class codes (`NUR 2`, `PRY4`, `JSS 1`, `BASIC 3`).
2. **Hard flags** (any one blocks auto-credit):
   | Flag | Trigger | "What to check" (UI text) |
   |---|---|---|
   | `POSSIBLE_DUPLICATE` | Same sender + same amount within the window of an earlier credit | "Same amount from the same sender 2 minutes apart. Check whether the parent paid twice." |
   | `NON_FEE_NARRATION` | Narration contains a non-fee word (uniform, books, bus, excursion, PTA, …) | "Looks like payment for uniform and books, not school fees." |
   | `COMPANY_PAYER_NO_CHILD` | Sender looks like a company (LTD, LIMITED, PLC, VENTURES, ENTERPRISES, NIG, SERVICES, …) and no child is named | "Paid by a company with no child named. Ask which child it's for." |
   | `CASH_DEPOSIT_CLASS_ONLY` | Cash channel, class code but no name | "Cash deposit marked NUR 2 only. These Nursery 2 children have a balance that fits: …" |
3. **Identity evidence** for each candidate student or family, using the name matcher:
   | Evidence | Strength |
   |---|---|
   | Student ID in narration | 95 |
   | Learned payer alias (sender or narration phrase) | 90 |
   | Student first name (nickname-aware) + surname in narration or sender | 85 |
   | Sender matches a listed guardian | 80 (family) |
   | Surname only | 40 (family) |
   | First name only | 35 |
   | Class code agrees | +10 |
4. **Amount fit** for each candidate:
   - equals the outstanding balance, or the expected term fee with/without optional items → **exact**
   - equals the sum of 2+ linked siblings' balances or fees (any subset, with/without items) → **sibling exact**. Each child gets their own figure.
   - between ₦5,000 and the balance → **instalment**
   - more than the balance → **overpayment**
   - fits nobody → `AMOUNT_FITS_NOBODY`
5. **Decide**. Auto-credit only when *all* of these hold:
   - no hard flag;
   - the top identity is ≥ 75 and points to one student, or to one family where the amount says which child or children;
   - the top candidate beats the runner-up by ≥ 20;
   - the amount fit is exact, sibling exact, or a valid instalment.

   Otherwise the outcome is `NEEDS_CONFIRMATION` with soft flags: `WEAK_IDENTITY`, `AMBIGUOUS_FAMILY`, `SIBLING_AMOUNT_MISMATCH` (comes with a suggested split proportional to each child's balance), `WHICH_CHILD`, `OVERPAYMENT`, `AMOUNT_FITS_NOBODY`, `NO_IDENTITY`.
6. **Explain**: every outcome carries `confidence` (0–100) and `reasons[]`, as codes plus parameters, e.g. `{code:'SENDER_IS_GUARDIAN', guardian:'Folasade Bakare'}`. The UI turns them into sentences. Confidence appears in the UI only as words: *Very likely* ≥ 85, *Possible* 60–84, *Unclear* < 60.

**Name matcher (Nigerian names)**
- Nickname dictionary as a data file with tests: Tobi ↔ Tobiloba / Oluwatobi / Tobiliyi, Ope ↔ Opeyemi / Opeoluwa, Ada ↔ Adaeze / Adanna / Adaobi, Chidi ↔ Chidiebere / Chidinma, Femi ↔ Oluwafemi, Funmi ↔ Olufunmilayo, Kemi ↔ Oluwakemi / Kemisola, Dayo ↔ Adedayo / Oladayo, Seun ↔ Oluwaseun, Tunde ↔ Babatunde, Nkem ↔ Nkemdirim, Emeka ↔ Chukwuemeka, Ngozi, Bisi ↔ Olabisi, Yemi ↔ Adeyemi / Oluyemi, and more.
- Rules: strip the `Oluwa-` / `Olu-` / `Chukwu-` / `Chi-` prefixes for comparison; a token prefix of ≥ 3 letters matches; Jaro-Winkler ≥ 0.92 for typos; ignore honorifics (MR, MRS, DR, CHIEF, ENGR, ALHAJI, PASTOR); read `MUMMY X` / `MUM X` / `DADDY X` / `IYA X` / `BABA X` as "parent of X".
- Schools can add their own `knownAs` per student, and learned aliases cover the rest.

**Learning**: when a bursar confirms a flagged transfer and leaves "Remember this payer" ticked (the default), Feewise saves `PayerAlias` records for the sender name and the distinctive narration phrase. Next term those give alias-strength identity. The amount must still fit before anything is auto-credited.

**Re-runs**: new imports and roster edits re-match only new and still-open credits. Auto-matches are kept. An operator-only "Re-match this term from scratch" recomputes every decision no person has made, shows what changed, and is audit-logged. Decisions made by people are never overwritten.

**Tests** (written before the UI and before the wiring):
- One test file per rule and per flag, with positive and negative cases.
- Name matcher table tests (nicknames, prefixes, honorifics, typos, guardian-surname mismatch).
- Property tests (fast-check): allocations sum to the credit amount; no allocation is ≤ 0; the same input gives the same output; a flagged credit never has allocations.
- **Golden test** on the Brookfield fixture: exactly 240 auto-matched, exactly the 7 tricky credits flagged (checked by ID against the fixture's answer key), and 0 of them carrying allocations.

## 7. Seed: Brookfield Academy (`packages/fixtures`)

A deterministic generator (seeded PRNG) writes the DB seed, `brookfield-sept-statement.csv` / `.xlsx` in a GTBank-like layout with preamble rows and some debit rows, and an **answer key** (the expected outcome for each credit, taken from how the generator built that credit, never from the engine).

- **Term**: First Term 2026/2027, 8 Sep – 18 Dec 2026. Statement period 1–30 Sep 2026.
- **11 classes / base fees (₦)**: Nursery 1 165,000 · Nursery 2 170,000 · Primary 1 185,000 · Primary 2 190,000 · Primary 3 195,000 · Primary 4 200,000 · Primary 5 210,000 · Primary 6 215,000 · JSS 1 245,000 · JSS 2 255,000 · JSS 3 265,000.
- **Optional items**: School bus ₦60,000, Feeding ₦35,000. Chosen so that no combination equals the ₦45,000 sibling shortfall.
- **236 students**, 20–23 per class. About 30 sibling families of 2–3 children. About 15% of guardians have a different surname from the child. 4 scholarships (50%), 3 staff-child discounts (25%), about 15 students with opening arrears.
- **247 credits** (generator: `packages/fixtures/src/brookfield.ts`; files via `pnpm --filter @feewise/fixtures generate`):
  - 128 direct, from 128 students. Covers full names, nicknames, student IDs, guardian-only payments (only children), guardians with a different surname naming the child, 2 companies that name the child, 4 named cash deposits, 3 typos, and 5 payments of the fee without bus/feeding.
  - 87 instalments, from 40 students (33 pay twice, 7 three times), always leaving a balance
  - 25 exact sibling transfers (22 pairs + 3 trios = 53 students)
  - 15 students pay nothing in September: 7 plain non-payers, plus the 8 tied up in tricky credits
  - Guardian phones use the non-mobile `0800` range, so no made-up number can reach a real person
  - **7 tricky:**
    1. "CHIDI AND ADA FEES": siblings, ₦45,000 short of their combined fees → `SIBLING_AMOUNT_MISMATCH`
    2. "MUMMY TOBI" from FOLASADE BAKARE, who is not on the guardian list (Tobi Akinola) → `WEAK_IDENTITY`
    3. "ADEBAYO SCHOOL FEES": two Adebayo families, no first name → `AMBIGUOUS_FAMILY`
    4. "HALLMARK LOGISTICS LTD": company, no child named → `COMPANY_PAYER_NO_CHILD`
    5. "CASH DEP NUR 2" → `CASH_DEPOSIT_CLASS_ONLY`
    6. A repeat of an earlier payment from the same sender for the same amount, 2 minutes later → `POSSIBLE_DUPLICATE` (the first one matches normally)
    7. "UNIFORM AND BOOKS" → `NON_FEE_NARRATION`
  - The other Adebayo-family payments name the child and **must auto-match**. This proves the ambiguity is judged per credit, not per surname.
- **Learning demo**: a small October statement fixture repeats a "MUMMY TOBI" transfer. Once the September one has been confirmed, it auto-matches *via a remembered payer*.

## 8. Report

Built from a `ReportSnapshot`: one pure function turns the DB data into all the report's numbers, and the snapshot is stored with the report so it can be regenerated identically. It's rendered as HTML (React server-side) and printed to PDF by Chromium in the worker.

**Title**: "Fee Reconciliation Report: Brookfield Academy, First Term 2026/2027". Under it: "As of 30 September 2026 · Statement period 1–30 September 2026".

1. **Summary**: "Brookfield Academy has collected 71% of this term's fees. ₦13.4m is still owed." Then a table: fees expected (₦, students) · collected and matched (₦, %) · still owed (₦, students) · paid in full · part-paid · not paid yet · transfers waiting for confirmation (count, ₦). Then one line: "Confirming the 7 open transfers could reduce the amount owed by up to ₦X." X = the sum of the open transfers' likely-match amounts, leaving out those suggested as not-a-fee or duplicate.
2. **Collection by class**: horizontal bars of ₦ still owed per class, largest first, % collected beside each bar, top two bars highlighted. Inline SVG, so no chart library is needed in the PDF.
3. **Who still owes**: student, class, paid (₦), balance (₦), last payment, parent's phone masked `0803 *** 4417`, note. Largest balance first.
4. **Transfers to confirm**: date, amount, narration as on the statement, sender, likely match, what to check. Newest first.
5. **How payments were matched**: "240 of 247 transfers matched (97%)": direct · instalments · siblings · waiting for confirmation (with "of which N matched using remembered payers").
6. **Next steps**: confirm the open transfers, send reminders (with the count of families), next report date.

**PDF**: A4 portrait, 12mm margins, body ≥ 10.5pt, tables that don't split rows across pages, page numbers, readable when zoomed on a phone in WhatsApp. Target size < 1 MB.

**XLSX debtor list**: an "All classes" sheet sorted by class order then balance, plus one sheet per class. Columns: student, class, expected, paid, balance, last payment, guardian, phone. Frozen header, ₦ number format.

**Reminder messages**: one per family (siblings combined), from a template the school can edit. Copy button plus a `wa.me` link with the text pre-filled. Feewise sends nothing itself. Default tone:
> Good afternoon Mrs Akinola. This is a gentle reminder from Brookfield Academy that Tobi's school fees for First Term 2026/2027 have a balance of ₦85,000. You can pay to Brookfield Academy, GTBank 0123456789. If you have already paid, please send us the receipt and we'll update our records. Thank you.

## 9. Security & data protection (NDPA 2023)

- **Roles** (Phase 6 enforces them; Phase 8 limits operators):
  | | Operator | Proprietor | Bursar |
  |---|---|---|---|
  | Onboard school, upload roster/statements, run matching | ✅ | – | upload statements only |
  | Confirm / reject transfers | ✅ | – | ✅ |
  | View summary & report | ✅ | ✅ | ✅ |
  | Download debtor XLSX, see reminders (full phone numbers) | – | ✅ | ✅ |
  | Manage school users | ✅ | ✅ | – |
  | Approve, limit or remove an operator's access | – | ✅ | – |
  | View the audit log | ✅ | ✅ | – |
  | Term dates, classes, fees, extras; start the next term | ✅ | ✅ | – |
  | Move a student to another class, mark them as left | ✅ | ✅ | ✅ |
  | Delete everything for the school | ✅ (and the proprietor must confirm) | request | – |
- **Operators work only with the school's consent** (Phase 8): a new school gives its creating operator 30 days of onboarding access; after that the proprietor approves each request for 7 or 30 days, and can remove access at any time. Access past its date ends on its own. The proprietor sees every operator action in the audit log.
- **Tenancy**: a Prisma client extension adds `schoolId` to every tenant query, taken from the request context. In Phase 6 Postgres **row-level security** becomes a backstop: each transaction sets `app.school_id`, and policies on every tenant table check it. Cross-tenant tests try to read another school's data through every endpoint.
- **Encryption at rest**: uploaded files use AES-256-GCM envelope encryption (a data key per file, wrapped by a master key from env, with a KMS-ready interface), so the files in MinIO are ciphertext. Guardian phone numbers are encrypted at field level. Production volumes must use disk encryption (noted in the deploy doc).
- **Audit log**: covers logins, uploads, mapping changes, every match decision (before → after), alias creation, report generation/download, debtor list download, viewing a student's detail, user/role changes, and delete-everything. Entries hold IDs and action names only. There's an operator page to browse them.
- **No personal data in logs**: pino redaction for known fields, logging of IDs only (a CLAUDE.md rule), sanitised Prisma errors, BullMQ jobs that carry IDs only, and a test that runs the golden import and checks no seeded name, phone or narration appears in the captured logs.
- **Delete everything**: the proprietor confirms by typing the school name. A `purge-school` job deletes the stored files, then every tenant row in one transaction, then sessions. It writes a final platform-level audit entry (school ID + name, actor, time, row counts).
- **Sessions**: httpOnly, SameSite=Lax cookies backed by Redis, with a 12h idle timeout and revocable. argon2id passwords. Invite links expire after 72h. Logins are rate-limited.
- Also planned: data minimisation (debits dropped, sender account numbers masked), retention job (§2.6), and a privacy notice/DPA template for schools as a non-code deliverable.

## 10. Brand & UI

**Voice**: warm, calm, plain English. "Transfers to confirm", "still owes", "paid in full", "remembered payer". Never "unreconciled", "allocation", "entity", "record".

**Palette** (contrast checked against background colours)
| Token | Hex | Use |
|---|---|---|
| `--fw-green-700` | `#1E5B4F` | Primary buttons, links, headings accent |
| `--fw-green-900` | `#143F37` | Primary hover, dark text on light green |
| `--fw-cream` | `#FBF7F0` | App background |
| `--fw-surface` | `#FFFFFF` | Cards, tables |
| `--fw-ink` | `#1F2A2E` | Body text |
| `--fw-muted` | `#5B6B70` | Secondary text (≥ 4.5:1 on cream) |
| `--fw-line` | `#E6DFD3` | Borders, dividers |
| `--fw-amber` / `--fw-amber-text` / `--fw-amber-bg` | `#C77D1A` / `#8A5A0B` / `#FDF1DC` | "To confirm" states. The fill colour is never used for text |
| `--fw-clay` / `--fw-clay-bg` | `#B5472F` / `#FBE9E4` | "Still owes", top-two class bars |
| `--fw-ok` / `--fw-ok-bg` | `#2F7D4F` / `#E5F2EA` | "Paid in full", matched |

**Type**: **Fraunces** (600, soft) for page titles and the report title, giving warmth. **Inter** for everything else, with tabular figures for money. Inter covers the ₦ glyph, which gets checked in Phase 1. Both fonts are self-hosted (no third-party font requests, which also lets Chromium render PDFs offline). Body text is 17px on phones with a 1.5 line height, money in tables is 16px, tap targets are ≥ 44px.

**Layout**: mobile first. A bottom tab bar on phones (Home · To confirm · Who owes · Reports), a Menu for other pages including Payments, and a sidebar on desktop. Tables turn into cards under 640px. The "To confirm" count badge shows on every screen.

**Money display**: `₦1,234,500` with no kobo in summaries, and `₦1,234,500.00` only on transaction details. Large summary figures read `₦13.4m`.

## 11. Phases

Each phase ends with something runnable, a summary (what changed, how to run it, what's next), and a stop to wait for approval.

### Phase 1: Data model + seed
- [x] pnpm monorepo, ESLint (blocks framework imports in `packages/matching` and `packages/shared`, plus I/O, clock and randomness in matching), Prettier, Vitest wiring. *Written, not yet run.*
- [x] `docker-compose.yml`: postgres, redis, minio, plus packages/api/worker/web under the `app` profile, with hot reload. *Written, not yet run.*
- [x] Prisma schema (§4). *Written, not yet validated.*
- [x] API/worker skeleton: env validation, a pino logger that keeps personal data out, Prisma + Redis, BullMQ connection, `GET /api/health`. Web: tokens, fonts, and a setup-check page.
- [x] Verified 2026-10-21: install, typecheck, lint and test all pass. The `init` migration is applied (27 tables, 16 enums). API `/api/health` returns ok (DB + Redis), the worker starts, and the web app serves and proxies to the API.
- [x] `git init` and first commit (`19842a5`).
- [x] `shared` helpers, tests first: money (`toKobo`, `fromDbKobo`/`toDbKobo`, `parseNairaToKobo`, `formatNaira`, `splitKobo`, `sumKobo`, `ratioBps`, `applyBps`, `formatPercent`), dates (Lagos, fixed UTC+1), phones (`normalisePhone`, `formatPhone`, `maskPhone`), and `expectedForEnrolment`. 108 tests, incl. fast-check properties.
- [x] Request context (`AsyncLocalStorage`), `SchoolAccessGuard` (dev stub), and tenant-scoped Prisma client. 39 unit tests + 9 integration tests against Postgres.
- [x] Brookfield generator + answer key + GTBank-style CSV/XLSX (Sept + Oct) + roster CSV. 37 tests pin every promise in §7.
- [x] Field encryption (AES-256-GCM `v1.` tokens + HMAC lookup hash), brought forward from Phase 2 because the seed stores guardian phones. `pnpm db:seed` / `db:reseed` load Brookfield's roster and fees.
- [x] Read-only API (`/api/schools`, and under `/api/schools/:slug`: `overview`, `fees`, `students`, `students/:id`) + web pages (Home, Fees, Students with search/class filter/paging, Student detail). Mobile bottom tabs, desktop sidebar. Guardian names shown, phones not (see §1).
- Not done in Phase 1, moved on purpose: Docker-based dev on this laptop (not enough RAM); seeding a dev operator user (Phase 6 with auth).
- `packages/fixtures`: Brookfield generator, statement CSV/XLSX, answer key. `pnpm db:seed`.
- Web: design tokens and fonts, app shell, and read-only pages: school overview, classes with fees, students (search, filter by class, see siblings).
- **See it**: `docker compose up` → `pnpm db:seed` → open http://localhost:5173 and browse Brookfield's 236 students and fee schedule.

### Phase 2: Import with column mapping
- [x] `FileStore` (envelope encryption, local-disk blob store, integrity check) and `audit.record()`.
- [x] Readers (CSV/XLSX from buffers, file kind from magic bytes; PDF/XLS refused with a reason), header detection + layout signature, Nigerian date/amount parsing, `readNarration` (sender + channel) in `packages/matching`.
- [x] Mapping (split / signed / CR-DR styles), suggestion, remembered per school + layout (date format re-checked per file), preview, skip reasons with row numbers.
- [x] `import-statement` job (IDs-only payload, in-process in dev), fingerprint de-duplication, debits counted and dropped, audit on every view and change.
- [x] Web: Statements tab → upload → check columns with live preview → import progress → Payments list.
- [x] `import-roster` (student list): built in Phase 7.
- Web: upload → map columns (with saved mapping suggested) → preview → import progress → transfers list.
- **See it**: upload `brookfield-sept-statement.xlsx`, map the columns once, then upload the CSV and watch the mapping get remembered. All 247 credits are listed and debits are skipped with a count.

### Phase 3: Matching engine + tests
- [x] `packages/matching`: `reconcile()` (pure, deterministic), name matcher (nicknames, dropped Oluwa-/Chukwu- prefixes, prefixes, typos, titles, "Mummy X"), hard flags, identity scoring, amount fits (balance, fee without extras, siblings' total, part payment), `reasonText()` / `whatToCheck()` / `confidenceWord()`.
- [x] Tests written first: rule files under `test/rules/` (grouped by rule family: identity, amount, siblings, hard flags, remembered payer), name-matcher table, fast-check invariants, golden test (240/247, every allocation equal to the answer key, exactly the 7 flags, October remembered payer).
- [x] `match-term` job: decides only new and still-open transfers, never people's decisions; runs after every import and on request; "re-match from scratch" is operator-only. Outcomes, reasons, suggestions and allocations stored in one transaction.
- [x] Web: Payments with All / To confirm / Matched, status, applied-to and "what to check"; payment detail with "Why"; student payments with a running balance; home shows collected and transfers to confirm.
- **See it**: `pnpm --filter @feewise/matching test` passes with 240/247 and the 7 named flags. In the app, run matching and open any transfer to read *why* it matched.

### Phase 4: Review screen ("Transfers to confirm")
- [x] Queue (newest first), one transfer at a time: what to check, likely match with balances, "which child?" choices, suggested split, the earlier payment for possible duplicates.
- [x] Actions: confirm suggestion · choose children with a split editor (must add up exactly) · not a fee · duplicate · leave for later. "Remember this payer" ticked by default. Undo straight after, and "Undo this decision" on any decided payment. Everything audit-logged.
- [x] Learning loop: confirming saves the sender (titles stripped) and any "Mummy X" phrase. Each decision re-matches what's still open. Undo forgets payers learned from that decision. Verified with the October fixture (11/11 matched, MUMMY TOBI through the remembered payer).
- [x] "To confirm" tab with a count badge on phones and the sidebar.
- **See it**: clear all 7 Brookfield transfers on a phone-width screen, then import October and see MUMMY TOBI matched via a remembered payer.

### Phase 5: Report PDF + XLSX + reminders
- [x] `buildSnapshot()` (pure, tests first): summary + headline sentence, what confirming could take off the amount owed (leaving out likely non-fees and duplicates), classes by amount owed with the top two highlighted, who still owes (largest first, masked phone, plain note), transfers to confirm (newest first, likely match, what to check), how payments were matched, next steps. Payments dated after the as-of date are left out.
- [x] `renderReminder()` (pure, tests first): the school's template, "Mrs/Mr Surname" for mothers and fathers, "Tobi and Kemi’s", the family's total balance, and a `wa.me` link. Unknown placeholders are left alone; no number means copy-only.
- [x] `generate-report` job: snapshot → A4 PDF (`@react-pdf/renderer`, page numbers, rows never split, ~50 KB) + XLSX ("All classes" in class order, then one sheet per class, frozen header, ₦ format, full phones), both stored through `FileStore` (encrypted). The snapshot is saved with the report, so it never changes.
- [x] API: `POST/GET reports`, `reports/:id/status` (for polling, no personal data), `reports/:id` (audited), `reports/:id/pdf|xlsx` (audited, `no-store`), live `debtors` and `reminders` (audited; phones decrypted in memory only).
- [x] Web: Who owes (cards on phones, table wider, class filter), Reminders (copy, open in WhatsApp), Reports (make, list, download), Report (summary, class bars, matching, next steps). Phone tabs: Home · To confirm · Who owes · Reports.
- **See it**: generate the Brookfield report, open the PDF on your phone, open the XLSX, copy a reminder into WhatsApp.

### Phase 6: Auth, roles, audit, multi-tenancy hardening
- [x] Sign-in: argon2id passwords, opaque session cookies (httpOnly, SameSite=Lax, Secure in production) backed by Redis with 12h idle / 7-day absolute timeouts, sign-out, rate limits per email (5 / 15 min) and per IP. Failed sign-ins look the same for unknown emails and wrong passwords.
- [x] Invites: proprietors and operators make a one-time link (72h, only its hash stored); new people set a name and password, existing accounts prove theirs. People page: members, pending invites, cancel, remove (signs them out everywhere; a school keeps at least one proprietor).
- [x] Roles: `SchoolAccessGuard` checks membership or operator assignment (404 for other schools), and `@Allow(...)` narrows routes per the §9 table. The web hides what a role can't do (`lib/permissions.ts`); phones get a Menu for the rest.
- [x] Row-level security: `feewise_app` role (`prisma/roles.sql`), policies on every school-owned table, `app.school_id` set per transaction, `tenantTransaction()`. `rls.int.ts` proves Postgres itself refuses other schools' rows and that every table with `school_id` has a policy.
- [x] Audit log page for operators (filter, paging, plain-English actions). Student detail views are now audited too.
- [x] Delete everything: proprietor asks, operator confirms, `purge-school` job deletes files, rows, school-only accounts and their sessions, and writes a platform-level `school.deleted` entry.
- [x] Retention: statement files get a delete date at import (term end + 365 days); a daily job removes due files.
- [x] Security headers and an origin check on writes. Riverside Montessori seeded with demo users for every role.
- [x] `http.int.ts` runs the built API: golden import over HTTP, every school route tried from the other school (routes found from the controllers), Riverside deleted end to end, and the captured logs checked for every seeded name, phone, narration, email and the password.
- **See it**: log in as each role and see different menus. As Brookfield's bursar, try to open a Riverside URL and get refused. Delete Riverside and see the audit entry.

### Phase 7: Onboarding a school
- [x] "Set up a new school" (operators): name and web address, the first term, classes and fees (with quick-start lists for nursery/primary and secondary), optional extras and payment details. Creates everything in one transaction, assigns the operator, and shows the proprietor's invite link.
- [x] Student-list import with the statement reader: header detection, suggested columns (separate or whole names, either order, student ID, family code, two parents and phones, arrears, Yes/No extras), remembered layouts, a preview with plain reasons for left-out rows and a list of unknown classes, then an `import-roster` job that creates or updates students, families, parents (phones encrypted), enrolments, arrears and extras, and queues matching.
- [x] `pnpm --filter @feewise/api ops`: `create-operator`, `assign-operator`, `reset-password` (one-time passwords printed on the terminal only). Change-password page for everyone.
- [x] Tests: roster rules (14 unit tests), onboarding integration (Brookfield's own student CSV into a new school reproduces its 236 students, families, parents, arrears and extras; re-import updates; sibling grouping by phone), password change, and the HTTP test covers the new routes and roles.
- **See it**: as the operator, set up a school from the school list, copy the proprietor's link, then import `packages/fixtures/output/brookfield-students.csv` (`pnpm --filter @feewise/fixtures generate`) after matching the classes.

### Phase 8: Operators work with the school's consent
- [x] A: proprietors open the audit log, with a "By Feewise operators" filter and an operator label on each entry.
- [x] B: the People page lists Feewise operators with their access; proprietors approve requests (7 or 30 days), decline them, or remove access at once. Operators ask again from their school list. Home tells the proprietor when an operator is waiting.
- [x] C: every operator assignment has a status and an end date; the guard lets an operator in only while it's approved and unexpired, and tells them why when it isn't.
- [x] D: the who-owes spreadsheet and reminders (full phone numbers) are for school staff only; the web hides them from operators.
- [x] Tests: access rules (unit), and the HTTP test removes, re-requests, approves and expires an operator's access, and checks operators get no full phone numbers.
- **See it**: as Brookfield's proprietor, open People and remove the demo operator's access; sign in as the operator and see the school marked as removed; ask for access; approve it for 7 days as the proprietor; open the audit log and filter by Feewise operators.

### Phase 9: Running the school year
- [x] School setup (proprietor and operator): the term's dates; add, rename, re-code, reorder and remove (if never used) classes; change fees; add, change and remove extras and which classes offer them. Fee changes re-match the transfers still waiting.
- [x] Students: move to another class this term, mark as left the school, or bring back (proprietor, bursar, operator).
- [x] Start the next term: First → Second → Third → First of the next session; dates; at a new session, where each class goes (default: up one; the top class leaves). A live summary of who continues, who leaves, arrears and credit carried. Copies fees, extras, scholarships; carries balances; closes the old term in one transaction. Refused while transfers wait unless the school chooses otherwise.
- [x] Tests: rollover rules (6 unit tests) and the school year on Brookfield (fees, classes, extras, carrying balances both ways, promotions and graduation).
- **See it**: as the proprietor, open School setup, change a fee, then Start Second Term and read the summary before pressing Start.

### Phase 10: Complete the demo payment workflows
- [x] `pnpm db:seed` adds Brookfield's September statement through the normal encrypted upload/import/matching services when its open term is empty. It is safe to re-run and skips terms that already have imports or payments.
- [x] Statements keeps its file picker and also accepts dropped CSV and XLSX files.
- [x] Payments is linked from the desktop sidebar and phone Menu. Bursars and proprietors can record cash, POS or other payments for one or more students; the existing API validates, audits and applies the payment.
- [x] Tests cover the seeded 247/240/7 result, seed idempotency, and role-based access to manual payment entry.
- **See it**: run `pnpm db:seed`, open Bank statements to see the imported Brookfield statement and its seven payments to confirm, then use Payments → Record a cash, POS or other payment as the bursar or proprietor.

## 12. Later (not v1)
PDF statement parser (plugs into §5) · phone OTP login · direct bank feeds (Mono/Okra) · WhatsApp Business API sending · splitting instalments across siblings by fee share · parent self-service receipt upload.

## 13. V2 (planned, not started)

V2 expands Feewise from fee reconciliation into a school's financial picture. Work is split into two
initial features so the proprietor's overview is clear before expenses and account reconciliation
are added. Each feature will be planned in detail before implementation.

1. **Proprietor financial overview and home dashboard**
   - Make the term's fee position immediately clear: fees expected, fees received and applied,
     payments awaiting confirmation or matching, and the remaining amount owed.
   - Show student credit separately. Do not count expected fees as money received, or count
     unconfirmed payments as collected.
   - Keep the current term and collection figures distinct from whole-school cash and expenses.
     Link to the dedicated reconciliation view for that broader picture.
2. **Expenses, other income and account reconciliation**
   - Reconcile money coming in and going out by school bank account and over a month or term.
     Show statement entries, recorded payments and expenses, items still unmatched, and any
     difference that needs attention.
   - Money out from the same bank statements (today debits are dropped): Feewise suggests a
     category from the narration (salaries, suppliers, utilities, rent, maintenance, transport, …)
     and a person confirms it; it learns, like remembered payers.
   - Cash expenses entered by hand. Record other income such as uniforms and books, which can
     currently be marked "not school fees".
   - Show fees and other income separately from expenses, with totals by month and term and what
     remains after recorded spending. Later: budget against actual and a cash-flow outlook.
   - Support several bank accounts per school; transfers between a school's own accounts must not
     be counted as income or spending.
   - Export for the school's accountant (Excel; QuickBooks/Sage/Zoho formats). Feewise is the
     financial picture, not bookkeeping or tax.
   - **Privacy first**: debits bring in staff salaries (sensitive personal data under NDPA).
     Expenses are visible to the proprietor (or a new "accountant" role) only, the privacy notice
     and DPA template are updated, and logs stay free of names and amounts as today.
3. **A dedicated account number per student or family** (Paystack/Flutterwave virtual accounts),
   so every payment is matched for certain.
4. **Online payment links in reminders** (card or transfer from WhatsApp).
5. **Automatic reminders** by WhatsApp Business or SMS, on a schedule the school sets.
6. **Receipts to parents** when their payment is matched.
7. **Email**: invites, password resets, operator access requests, and a weekly summary to the
   proprietor.
8. **Direct bank feeds** (Mono, Okra) instead of uploading statements.
9. **Payment plans**: agreed instalments with due dates; "behind schedule" rather than only "owes".
10. **Groups of schools**: one view for an owner with several branches.
11. **A parent portal**: balance, payment history, and uploading a receipt for a transfer Feewise
    didn't recognise.

