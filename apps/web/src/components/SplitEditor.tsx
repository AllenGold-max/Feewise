import { formatNaira, toKobo, type Kobo } from '@feewise/shared';
import { useEffect, useState } from 'react';
import { useStudents } from '../lib/api';
import { checkSplit, type SplitRow } from '../lib/split';
import { Money } from './ui';

const PROBLEM: Record<NonNullable<ReturnType<typeof checkSplit>['problem']>, string> = {
  NO_CHILDREN: 'Add the child (or children) this payment is for.',
  BAD_AMOUNT: 'Each child needs an amount above ₦0, like 185,000.',
  SAME_CHILD_TWICE: 'Each child can only appear once.',
  LEFT_OVER: '',
  TOO_MUCH: '',
};

/** Choose which children a payment was for, and how much for each. The parts must add up to the payment. */
export function SplitEditor({
  slug,
  totalKobo,
  initial,
  onDone,
  onCancel,
  busy,
}: {
  slug: string;
  totalKobo: Kobo;
  initial: SplitRow[];
  onDone: (allocations: Array<{ studentId: string; amountKobo: number }>) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const [rows, setRows] = useState<SplitRow[]>(initial);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(draft.trim()), 300);
    return () => clearTimeout(timer);
  }, [draft]);
  const found = useStudents(slug, { search, classCode: '', page: 1 });
  const check = checkSplit(totalKobo, rows);

  const add = (r: Omit<SplitRow, 'amountText'>) => {
    // A single child gets the whole payment; later children start with whatever is left.
    const left = Math.max(0, check.remainingKobo);
    setRows((current) => [
      ...current,
      {
        ...r,
        amountText: formatNaira(toKobo(current.length === 0 ? totalKobo : left), {
          kobo: true,
        }).replace('₦', ''),
      },
    ]);
    setDraft('');
  };

  return (
    <div className="flex flex-col gap-3">
      {rows.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <li key={r.studentId} className="rounded-xl border border-fw-line bg-fw-surface p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-sm text-fw-muted">
                    {r.className ? `${r.className} · ` : ''}owes <Money kobo={r.balanceKobo} />
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRows((current) => current.filter((_, j) => j !== i))}
                  className="min-h-11 rounded-lg px-3 text-fw-clay"
                  aria-label={`Remove ${r.name}`}
                >
                  Remove
                </button>
              </div>
              <label className="mt-2 flex items-center gap-2">
                <span className="text-fw-muted">₦</span>
                <input
                  inputMode="decimal"
                  value={r.amountText}
                  onChange={(e) =>
                    setRows((current) =>
                      current.map((x, j) => (j === i ? { ...x, amountText: e.target.value } : x)),
                    )
                  }
                  className="money min-h-11 w-full rounded-xl border border-fw-line px-3 text-right"
                  aria-label={`Amount for ${r.name}`}
                />
              </label>
            </li>
          ))}
        </ul>
      ) : null}

      <label>
        <span className="sr-only">Find a child to add</span>
        <input
          type="search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Find a child by name or student ID"
          className="min-h-11 w-full rounded-xl border border-fw-line bg-fw-surface px-4"
        />
      </label>
      {search && found.data ? (
        <ul className="flex flex-col gap-1">
          {found.data.items
            .filter((s) => !rows.some((r) => r.studentId === s.id))
            .slice(0, 6)
            .map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() =>
                    add({
                      studentId: s.id,
                      name: s.fullName,
                      className: s.className,
                      balanceKobo: toKobo(s.expectedKobo - s.paidKobo),
                    })
                  }
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-left hover:bg-fw-cream"
                >
                  <span>
                    <span className="font-medium">{s.fullName}</span>
                    <span className="text-fw-muted"> · {s.className}</span>
                  </span>
                  <span className="text-sm text-fw-muted">
                    owes <Money kobo={toKobo(s.expectedKobo - s.paidKobo)} />
                  </span>
                </button>
              </li>
            ))}
          {found.data.items.length === 0 ? (
            <li className="px-3 text-fw-muted">No child matches that.</li>
          ) : null}
        </ul>
      ) : null}

      <p
        className={`rounded-xl p-3 ${check.ready ? 'bg-fw-ok-bg' : 'bg-fw-cream'}`}
        aria-live="polite"
      >
        {check.ready ? (
          <>
            All of the <Money kobo={totalKobo} /> is applied.
          </>
        ) : check.problem === 'LEFT_OVER' ? (
          <>
            <Money kobo={toKobo(check.remainingKobo)} className="font-semibold" /> left to apply.
          </>
        ) : check.problem === 'TOO_MUCH' ? (
          <>
            <Money kobo={toKobo(-check.remainingKobo)} className="font-semibold" /> too much. The
            parts must add up to <Money kobo={totalKobo} />.
          </>
        ) : (
          PROBLEM[check.problem!]
        )}
      </p>

      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          disabled={!check.ready || busy}
          onClick={() => onDone(check.allocations)}
          className="min-h-11 flex-1 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Confirm these children'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-ink"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
