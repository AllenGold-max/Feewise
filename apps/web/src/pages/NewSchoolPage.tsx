import {
  createSchoolSchema,
  lagosToday,
  parseNairaToKobo,
  slugify,
  type CreatedSchool,
  type Kobo,
} from '@feewise/shared';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Card, ErrorMessage, PageTitle, SectionTitle } from '../components/ui';
import { useAbilities, useCreateSchool } from '../lib/api';

type ClassRow = { name: string; code: string; fee: string };
type ExtraRow = { name: string; amount: string };

const PRESETS: Record<string, string[]> = {
  'Nursery and primary': [
    'Creche',
    'Nursery 1',
    'Nursery 2',
    'Primary 1',
    'Primary 2',
    'Primary 3',
    'Primary 4',
    'Primary 5',
    'Primary 6',
  ],
  Secondary: ['JSS 1', 'JSS 2', 'JSS 3', 'SSS 1', 'SSS 2', 'SSS 3'],
};

const codeFor = (name: string) =>
  name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);

/** The session that's running now: from September, the new one. */
function currentSession(): string {
  const [year, month] = lagosToday().split('-').map(Number) as [number, number];
  return month >= 8 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}

const input = 'min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3';

export function NewSchoolPage() {
  const { me } = useAbilities('');
  const create = useCreateSchool();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [session, setSession] = useState(currentSession);
  const [termName, setTermName] = useState<'FIRST' | 'SECOND' | 'THIRD'>('FIRST');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [classes, setClasses] = useState<ClassRow[]>([{ name: '', code: '', fee: '' }]);
  const [extras, setExtras] = useState<ExtraRow[]>([]);
  const [payment, setPayment] = useState({ accountName: '', bankName: '', accountNumber: '' });
  const [proprietorEmail, setProprietorEmail] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedSchool | null>(null);

  if (me && me.platformRole !== 'OPERATOR') {
    return <Card>Only a Feewise operator can set up a new school.</Card>;
  }
  if (created) return <Created school={created} />;

  const setClass = (i: number, patch: Partial<ClassRow>) =>
    setClasses((rows) =>
      rows.map((row, j) =>
        j === i
          ? {
              ...row,
              ...patch,
              ...(patch.name !== undefined && row.code === codeFor(row.name)
                ? { code: codeFor(patch.name) }
                : {}),
            }
          : row,
      ),
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    const money = (text: string, what: string): Kobo => {
      const value = text.trim() === '' ? null : parseNairaToKobo(text.replace(/^₦/, ''));
      if (value === null || value < 0)
        throw new Error(`Enter the fee for ${what} in naira, like 185,000`);
      return value;
    };
    try {
      const anyPayment = Object.values(payment).some((v) => v.trim());
      const parsed = createSchoolSchema.safeParse({
        name,
        slug,
        term: { session, name: termName, startsOn, endsOn },
        classes: classes
          .filter((c) => c.name.trim())
          .map((c) => ({
            name: c.name,
            code: c.code || codeFor(c.name),
            feeKobo: money(c.fee, c.name),
          })),
        feeItems: extras
          .filter((x) => x.name.trim())
          .map((x) => ({ name: x.name, amountKobo: money(x.amount, x.name) })),
        payment: anyPayment ? payment : null,
        proprietorEmail,
      });
      if (!parsed.success) {
        setProblem(parsed.error.issues[0]?.message ?? 'Check the form and try again.');
        return;
      }
      create.mutate(parsed.data, { onSuccess: setCreated });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Check the form and try again.');
    }
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 md:py-12">
      <Link
        to="/"
        className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
      >
        ← All schools
      </Link>
      <PageTitle
        title="Set up a new school"
        subtitle="Everything Feewise needs before the first statement: the term, the classes and their fees. The proprietor gets an invite link at the end."
      />
      <form onSubmit={submit} className="flex flex-col gap-6">
        <Card>
          <SectionTitle>The school</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="School name">
              <input
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!slugEdited) setSlug(slugify(e.target.value));
                }}
                className={input}
              />
            </Field>
            <Field label="Web address" hint={slug ? `feewise…/s/${slug}` : 'Made from the name'}>
              <input
                required
                value={slug}
                onChange={(e) => {
                  setSlugEdited(true);
                  setSlug(slugify(e.target.value));
                }}
                className={input}
              />
            </Field>
            <Field label="Proprietor’s email" hint="They get an invite link to sign in.">
              <input
                type="email"
                required
                value={proprietorEmail}
                onChange={(e) => setProprietorEmail(e.target.value)}
                className={input}
              />
            </Field>
          </div>
        </Card>

        <Card>
          <SectionTitle>This term</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Session">
              <input
                required
                value={session}
                onChange={(e) => setSession(e.target.value)}
                placeholder="2026/2027"
                className={input}
              />
            </Field>
            <Field label="Term">
              <select
                value={termName}
                onChange={(e) => setTermName(e.target.value as typeof termName)}
                className={input}
              >
                <option value="FIRST">First term</option>
                <option value="SECOND">Second term</option>
                <option value="THIRD">Third term</option>
              </select>
            </Field>
            <Field label="Starts on">
              <input
                type="date"
                required
                value={startsOn}
                onChange={(e) => setStartsOn(e.target.value)}
                className={input}
              />
            </Field>
            <Field label="Ends on">
              <input
                type="date"
                required
                value={endsOn}
                onChange={(e) => setEndsOn(e.target.value)}
                className={input}
              />
            </Field>
          </div>
        </Card>

        <Card>
          <SectionTitle>Classes and fees</SectionTitle>
          <p className="mb-3 text-fw-muted">
            In the order the school runs them. The fee is this term’s tuition, in naira.
          </p>
          <div className="mb-4 flex flex-wrap gap-2">
            {Object.entries(PRESETS).map(([label, names]) => (
              <button
                key={label}
                type="button"
                onClick={() =>
                  setClasses((rows) => [
                    ...rows.filter((r) => r.name.trim()),
                    ...names.map((n) => ({ name: n, code: codeFor(n), fee: '' })),
                  ])
                }
                className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-4 font-semibold text-fw-green-700 hover:bg-fw-cream"
              >
                Add {label.toLowerCase()} classes
              </button>
            ))}
          </div>
          <ul className="flex flex-col gap-3">
            {classes.map((c, i) => (
              <li
                key={i}
                className="grid grid-cols-[1fr_7rem] gap-2 sm:grid-cols-[1fr_8rem_9rem_auto]"
              >
                <input
                  aria-label="Class name"
                  placeholder="Class name"
                  value={c.name}
                  onChange={(e) => setClass(i, { name: e.target.value })}
                  className={input}
                />
                <input
                  aria-label="Short code"
                  placeholder="Code"
                  value={c.code}
                  onChange={(e) => setClass(i, { code: e.target.value.toUpperCase() })}
                  className={input}
                />
                <input
                  aria-label={`Fee for ${c.name || 'this class'}`}
                  inputMode="decimal"
                  placeholder="Fee (₦)"
                  value={c.fee}
                  onChange={(e) => setClass(i, { fee: e.target.value })}
                  className={`${input} money text-right`}
                />
                <button
                  type="button"
                  onClick={() => setClasses((rows) => rows.filter((_, j) => j !== i))}
                  className="min-h-11 rounded-xl px-3 font-semibold text-fw-clay"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setClasses((rows) => [...rows, { name: '', code: '', fee: '' }])}
            className="mt-3 min-h-11 font-semibold text-fw-green-700"
          >
            + Add a class
          </button>
        </Card>

        <Card>
          <SectionTitle>Extras (optional)</SectionTitle>
          <p className="mb-3 text-fw-muted">
            Things only some students pay for, like the school bus or feeding. The student list says
            who takes them.
          </p>
          <ul className="flex flex-col gap-3">
            {extras.map((x, i) => (
              <li key={i} className="grid grid-cols-[1fr_9rem_auto] gap-2">
                <input
                  aria-label="Extra"
                  placeholder="e.g. School bus"
                  value={x.name}
                  onChange={(e) =>
                    setExtras((rows) =>
                      rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)),
                    )
                  }
                  className={input}
                />
                <input
                  aria-label="Amount"
                  inputMode="decimal"
                  placeholder="Amount (₦)"
                  value={x.amount}
                  onChange={(e) =>
                    setExtras((rows) =>
                      rows.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)),
                    )
                  }
                  className={`${input} money text-right`}
                />
                <button
                  type="button"
                  onClick={() => setExtras((rows) => rows.filter((_, j) => j !== i))}
                  className="min-h-11 rounded-xl px-3 font-semibold text-fw-clay"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setExtras((rows) => [...rows, { name: '', amount: '' }])}
            className="mt-3 min-h-11 font-semibold text-fw-green-700"
          >
            + Add an extra
          </button>
        </Card>

        <Card>
          <SectionTitle>Where parents pay (optional)</SectionTitle>
          <p className="mb-3 text-fw-muted">Shown in the reminder messages to parents.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Account name">
              <input
                value={payment.accountName}
                onChange={(e) => setPayment({ ...payment, accountName: e.target.value })}
                className={input}
              />
            </Field>
            <Field label="Bank">
              <input
                value={payment.bankName}
                onChange={(e) => setPayment({ ...payment, bankName: e.target.value })}
                className={input}
              />
            </Field>
            <Field label="Account number">
              <input
                inputMode="numeric"
                value={payment.accountNumber}
                onChange={(e) => setPayment({ ...payment, accountNumber: e.target.value })}
                className={input}
              />
            </Field>
          </div>
        </Card>

        {problem ? (
          <div className="rounded-2xl border border-fw-clay/30 bg-fw-clay-bg p-5" role="alert">
            {problem}
          </div>
        ) : null}
        {create.error ? <ErrorMessage error={create.error} /> : null}
        <button
          type="submit"
          disabled={create.isPending}
          className="min-h-11 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60 sm:self-start"
        >
          {create.isPending ? 'Setting it up…' : 'Set up the school'}
        </button>
      </form>
    </main>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span>{label}</span>
      {children}
      {hint ? <span className="text-sm text-fw-muted">{hint}</span> : null}
    </label>
  );
}

function Created({ school }: { school: CreatedSchool }) {
  const [copied, setCopied] = useState(false);
  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <PageTitle
        title={`${school.name} is set up`}
        subtitle="Two things left: invite the proprietor, and import the student list."
      />
      <Card className="mb-4">
        <p className="font-semibold">1. Send the proprietor their invite link</p>
        <p className="mt-1 text-fw-muted">Only send it to them: it works once, for 3 days.</p>
        <p className="mt-3 break-all rounded-xl bg-fw-cream p-3 font-mono text-sm">
          {school.inviteUrl}
        </p>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(school.inviteUrl).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
          className="mt-3 min-h-11 rounded-xl border border-fw-line bg-fw-surface px-4 font-semibold text-fw-green-700"
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </Card>
      <Card>
        <p className="font-semibold">2. Import the student list</p>
        <p className="mt-1 text-fw-muted">
          An Excel or CSV list from the school, with each student’s class and parents’ phone
          numbers.
        </p>
        <Link
          to={`/s/${school.slug}/students/import`}
          className="mt-3 flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 sm:inline-flex"
        >
          Import the student list
        </Link>
      </Card>
    </main>
  );
}
