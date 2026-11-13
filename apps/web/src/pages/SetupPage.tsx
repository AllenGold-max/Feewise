import {
  formatNaira,
  parseNairaToKobo,
  type Kobo,
  type SetupClass,
  type SetupFeeItem,
} from '@feewise/shared';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle, SectionTitle } from '../components/ui';
import { useAbilities, useSchoolSetup, useSetupChange } from '../lib/api';

const input = 'min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3';
const small =
  'min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3 font-semibold disabled:opacity-40';

/** Naira as typed ("185,000") to kobo; null when it isn't an amount. */
const toKoboInput = (text: string): Kobo | null => {
  const value = parseNairaToKobo(text.trim().replace(/^₦/, ''));
  return value !== null && value >= 0 ? value : null;
};
const nairaText = (kobo: number) => formatNaira(kobo as Kobo).replace('₦', '');
const codeFor = (name: string) =>
  name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);

export function SetupPage() {
  const { slug = '' } = useParams();
  const { can } = useAbilities(slug);
  const setup = useSchoolSetup(slug);

  if (!can.setup)
    return <Card>The proprietor and your Feewise operator manage the school’s setup.</Card>;
  if (setup.isPending) return <Loading what="the school’s setup" />;
  if (setup.error) return <ErrorMessage error={setup.error} />;
  const s = setup.data;
  if (!s.term) return <Card>There’s no open term.</Card>;

  return (
    <>
      <PageTitle
        title="School setup"
        subtitle={`${s.term.label}: the term, classes, fees and extras. Changing a fee updates what every student in that class owes.`}
      />
      <TermDates slug={slug} startsOn={s.term.startsOn} endsOn={s.term.endsOn} />
      <Classes slug={slug} classes={s.classes} />
      <Extras slug={slug} items={s.feeItems} classes={s.classes} />

      {s.next ? (
        <Card className="mt-6">
          <SectionTitle>When this term ends</SectionTitle>
          <p>
            Start {s.next.label}. Every student is carried forward with what they still owe (or have
            in credit), their extras and their scholarships
            {s.next.newSession ? ', and moves up a class' : ''}.
          </p>
          <Link
            to="next-term"
            className="mt-3 flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 sm:inline-flex"
          >
            Start {s.next.label}
          </Link>
        </Card>
      ) : null}
    </>
  );
}

function TermDates({ slug, startsOn, endsOn }: { slug: string; startsOn: string; endsOn: string }) {
  const change = useSetupChange(slug);
  const [dates, setDates] = useState({ startsOn, endsOn });
  const changed = dates.startsOn !== startsOn || dates.endsOn !== endsOn;
  return (
    <Card className="mb-6">
      <SectionTitle>Term dates</SectionTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          change.mutate({ path: 'term', body: dates });
        }}
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <label className="flex flex-col gap-1">
          <span>Starts</span>
          <input
            type="date"
            required
            value={dates.startsOn}
            onChange={(e) => setDates({ ...dates, startsOn: e.target.value })}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span>Ends</span>
          <input
            type="date"
            required
            value={dates.endsOn}
            onChange={(e) => setDates({ ...dates, endsOn: e.target.value })}
            className={input}
          />
        </label>
        <button
          type="submit"
          disabled={!changed || change.isPending}
          className={`${small} text-fw-green-700`}
        >
          Save dates
        </button>
      </form>
      {change.error ? <ErrorMessage error={change.error} /> : null}
    </Card>
  );
}

function Classes({ slug, classes }: { slug: string; classes: SetupClass[] }) {
  const change = useSetupChange(slug);
  const [adding, setAdding] = useState({ name: '', code: '', fee: '' });
  const [problem, setProblem] = useState<string | null>(null);
  const move = (index: number, by: -1 | 1) => {
    const ids = classes.map((c) => c.id);
    [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
    change.mutate({ path: 'classes/order', body: { classIds: ids } });
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const feeKobo = toKoboInput(adding.fee);
    if (feeKobo === null) return setProblem('Enter the fee in naira, like 185,000.');
    setProblem(null);
    change.mutate(
      {
        path: 'classes',
        body: { name: adding.name, code: adding.code || codeFor(adding.name), feeKobo },
      },
      { onSuccess: () => setAdding({ name: '', code: '', fee: '' }) },
    );
  };

  return (
    <Card className="mb-6">
      <SectionTitle>Classes and fees</SectionTitle>
      <p className="mb-3 text-fw-muted">
        In the order the school runs them; at a new session, each class moves up to the next.
      </p>
      <ul className="flex flex-col gap-3">
        {classes.map((c, i) => (
          <ClassRow
            key={c.id}
            slug={slug}
            c={c}
            first={i === 0}
            last={i === classes.length - 1}
            onMove={(by) => move(i, by)}
            busy={change.isPending}
          />
        ))}
      </ul>
      <form
        onSubmit={add}
        className="mt-4 grid grid-cols-[1fr_7rem] gap-2 border-t border-fw-line pt-4 sm:grid-cols-[1fr_8rem_9rem_auto]"
      >
        <input
          aria-label="New class name"
          placeholder="New class"
          required
          value={adding.name}
          onChange={(e) => setAdding({ ...adding, name: e.target.value, code: adding.code || '' })}
          className={input}
        />
        <input
          aria-label="Code"
          placeholder={codeFor(adding.name) || 'Code'}
          value={adding.code}
          onChange={(e) => setAdding({ ...adding, code: e.target.value.toUpperCase() })}
          className={input}
        />
        <input
          aria-label="Fee"
          inputMode="decimal"
          placeholder="Fee (₦)"
          required
          value={adding.fee}
          onChange={(e) => setAdding({ ...adding, fee: e.target.value })}
          className={`${input} money text-right`}
        />
        <button type="submit" disabled={change.isPending} className={`${small} text-fw-green-700`}>
          Add class
        </button>
      </form>
      {problem ? <p className="mt-2 text-fw-clay">{problem}</p> : null}
      {change.error ? (
        <div className="mt-3">
          <ErrorMessage error={change.error} />
        </div>
      ) : null}
    </Card>
  );
}

function ClassRow({
  slug,
  c,
  first,
  last,
  onMove,
  busy,
}: {
  slug: string;
  c: SetupClass;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
  busy: boolean;
}) {
  const change = useSetupChange(slug);
  const [form, setForm] = useState({ name: c.name, code: c.code, fee: nairaText(c.feeKobo) });
  const feeKobo = toKoboInput(form.fee);
  const changed = form.name !== c.name || form.code !== c.code || feeKobo !== c.feeKobo;
  const save = () =>
    change.mutate({
      path: `classes/${c.id}`,
      body: {
        ...(form.name !== c.name ? { name: form.name } : {}),
        ...(form.code !== c.code ? { code: form.code } : {}),
        ...(feeKobo !== null && feeKobo !== c.feeKobo ? { feeKobo } : {}),
      },
    });
  return (
    <li className="flex flex-col gap-2">
      <div className="grid grid-cols-[1fr_7rem] gap-2 sm:grid-cols-[1fr_8rem_9rem]">
        <input
          aria-label="Class name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className={input}
        />
        <input
          aria-label="Code"
          value={form.code}
          onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
          className={input}
        />
        <input
          aria-label={`Fee for ${c.name}`}
          inputMode="decimal"
          value={form.fee}
          onChange={(e) => setForm({ ...form, fee: e.target.value })}
          className={`${input} money text-right ${feeKobo === null ? 'border-fw-clay' : ''}`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="mr-auto text-fw-muted">
          {c.studentCount === 1 ? '1 student' : `${c.studentCount} students`}
        </span>
        {changed ? (
          <button
            type="button"
            disabled={busy || change.isPending || feeKobo === null}
            onClick={save}
            className={`${small} bg-fw-green-700 text-white`}
          >
            Save
          </button>
        ) : null}
        <button
          type="button"
          aria-label={`Move ${c.name} up`}
          disabled={busy || first}
          onClick={() => onMove(-1)}
          className={small}
        >
          ↑
        </button>
        <button
          type="button"
          aria-label={`Move ${c.name} down`}
          disabled={busy || last}
          onClick={() => onMove(1)}
          className={small}
        >
          ↓
        </button>
        {c.studentCount === 0 ? (
          <button
            type="button"
            disabled={busy || change.isPending}
            onClick={() => change.mutate({ path: `classes/${c.id}/remove` })}
            className={`${small} text-fw-clay`}
          >
            Remove
          </button>
        ) : null}
      </div>
      {change.error ? <ErrorMessage error={change.error} /> : null}
    </li>
  );
}

function Extras({
  slug,
  items,
  classes,
}: {
  slug: string;
  items: SetupFeeItem[];
  classes: SetupClass[];
}) {
  const change = useSetupChange(slug);
  const [adding, setAdding] = useState({ name: '', amount: '' });
  const add = (e: FormEvent) => {
    e.preventDefault();
    const amountKobo = toKoboInput(adding.amount);
    if (amountKobo === null) return;
    change.mutate(
      {
        path: 'fee-items',
        body: { name: adding.name, amountKobo, classIds: classes.map((c) => c.id) },
      },
      { onSuccess: () => setAdding({ name: '', amount: '' }) },
    );
  };
  return (
    <Card>
      <SectionTitle>Extras</SectionTitle>
      <p className="mb-3 text-fw-muted">
        Things only some students pay for. The student list says who takes each one.
      </p>
      <ul className="flex flex-col gap-4">
        {items.map((item) => (
          <ExtraRow key={item.id} slug={slug} item={item} classes={classes} />
        ))}
      </ul>
      <form
        onSubmit={add}
        className="mt-4 grid grid-cols-[1fr_9rem] gap-2 border-t border-fw-line pt-4 sm:grid-cols-[1fr_9rem_auto]"
      >
        <input
          aria-label="New extra"
          placeholder="New extra, e.g. School bus"
          required
          value={adding.name}
          onChange={(e) => setAdding({ ...adding, name: e.target.value })}
          className={input}
        />
        <input
          aria-label="Amount"
          inputMode="decimal"
          placeholder="Amount (₦)"
          required
          value={adding.amount}
          onChange={(e) => setAdding({ ...adding, amount: e.target.value })}
          className={`${input} money text-right`}
        />
        <button
          type="submit"
          disabled={change.isPending || toKoboInput(adding.amount) === null}
          className={`${small} text-fw-green-700`}
        >
          Add extra
        </button>
      </form>
      {change.error ? (
        <div className="mt-3">
          <ErrorMessage error={change.error} />
        </div>
      ) : null}
    </Card>
  );
}

function ExtraRow({
  slug,
  item,
  classes,
}: {
  slug: string;
  item: SetupFeeItem;
  classes: SetupClass[];
}) {
  const change = useSetupChange(slug);
  const [form, setForm] = useState({
    name: item.name,
    amount: nairaText(item.amountKobo),
    classIds: item.classIds,
  });
  const [confirmRemove, setConfirmRemove] = useState(false);
  const amountKobo = toKoboInput(form.amount);
  const classesChanged =
    form.classIds.length !== item.classIds.length ||
    form.classIds.some((id) => !item.classIds.includes(id));
  const changed = form.name !== item.name || amountKobo !== item.amountKobo || classesChanged;
  const toggle = (id: string) =>
    setForm((f) => ({
      ...f,
      classIds: f.classIds.includes(id) ? f.classIds.filter((x) => x !== id) : [...f.classIds, id],
    }));
  return (
    <li className="rounded-xl border border-fw-line p-3">
      <div className="grid grid-cols-[1fr_9rem] gap-2">
        <input
          aria-label="Extra"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className={input}
        />
        <input
          aria-label={`Amount for ${item.name}`}
          inputMode="decimal"
          value={form.amount}
          onChange={(e) => setForm({ ...form, amount: e.target.value })}
          className={`${input} money text-right`}
        />
      </div>
      <details className="mt-2">
        <summary className="min-h-11 cursor-pointer py-2 text-fw-green-700">
          Offered to{' '}
          {form.classIds.length === classes.length
            ? 'every class'
            : `${form.classIds.length} classes`}{' '}
          · {item.studentCount} students take it
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3">
          {classes.map((c) => (
            <label key={c.id} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={form.classIds.includes(c.id)}
                onChange={() => toggle(c.id)}
                className="size-5 accent-fw-green-700"
              />
              {c.name}
            </label>
          ))}
        </div>
      </details>
      <div className="mt-2 flex flex-wrap gap-2">
        {changed ? (
          <button
            type="button"
            disabled={change.isPending || amountKobo === null || form.classIds.length === 0}
            onClick={() =>
              change.mutate({
                path: `fee-items/${item.id}`,
                body: {
                  ...(form.name !== item.name ? { name: form.name } : {}),
                  ...(amountKobo !== null && amountKobo !== item.amountKobo ? { amountKobo } : {}),
                  ...(classesChanged ? { classIds: form.classIds } : {}),
                },
              })
            }
            className={`${small} bg-fw-green-700 text-white`}
          >
            Save
          </button>
        ) : null}
        {confirmRemove ? (
          <>
            <button
              type="button"
              disabled={change.isPending}
              onClick={() => change.mutate({ path: `fee-items/${item.id}/remove` })}
              className={`${small} bg-fw-clay text-white`}
            >
              Remove {item.name}
              {item.studentCount > 0 ? `: ${item.studentCount} students stop paying it` : ''}
            </button>
            <button type="button" onClick={() => setConfirmRemove(false)} className={small}>
              Keep it
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmRemove(true)}
            className={`${small} text-fw-clay`}
          >
            Remove
          </button>
        )}
      </div>
    </li>
  );
}
