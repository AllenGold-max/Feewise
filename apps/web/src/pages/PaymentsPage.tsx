import { useState } from 'react';
import { formatLongDate } from '@feewise/shared';
import { Link, useParams, useSearchParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle } from '../components/ui';
import { ManualPaymentForm } from '../components/ManualPaymentForm';
import {
  useAbilities,
  useMatchRuns,
  useRunMatching,
  useTransfers,
  type TransferFilters,
} from '../lib/api';
import { appliedSentence, STATUS_STYLE, STATUS_WORD } from '../lib/payment-labels';

const TABS: Array<{ status: TransferFilters['status']; label: string }> = [
  { status: 'ALL', label: 'All' },
  { status: 'TO_CONFIRM', label: 'To confirm' },
  { status: 'MATCHED', label: 'Matched' },
];

export function PaymentsPage() {
  const { slug = '' } = useParams();
  const [manualFormOpen, setManualFormOpen] = useState(false);
  const [manualPaymentSaved, setManualPaymentSaved] = useState(false);
  const [params, setParams] = useSearchParams();
  const importId = params.get('importId') ?? '';
  const status = (TABS.find((t) => t.status === params.get('status'))?.status ??
    'ALL') as TransferFilters['status'];
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const { data, error, isPending, isFetching } = useTransfers(slug, { importId, status, page });
  const runs = useMatchRuns(slug);
  const runMatching = useRunMatching(slug);
  const { can } = useAbilities(slug);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const running = runs.data?.[0]?.status === 'RUNNING' || runMatching.isPending;

  const update = (changes: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: true });
  };

  return (
    <>
      <PageTitle
        title="Payments in"
        subtitle={
          importId ? 'From one statement.' : 'Every payment into the school account, newest first.'
        }
      />

      {can.recordManualPayments ? (
        <div className="mb-4">
          <button
            type="button"
            onClick={() => {
              setManualFormOpen((open) => !open);
              setManualPaymentSaved(false);
            }}
            className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 hover:bg-fw-cream"
          >
            {manualFormOpen ? 'Close payment form' : 'Record a cash, POS or other payment'}
          </button>
        </div>
      ) : null}
      {manualPaymentSaved ? (
        <p
          className="mb-4 rounded-xl border border-fw-ok/30 bg-fw-ok-bg p-4 text-fw-ok"
          role="status"
        >
          Payment recorded.
        </p>
      ) : null}
      {manualFormOpen ? (
        <ManualPaymentForm
          slug={slug}
          onCancel={() => setManualFormOpen(false)}
          onSaved={() => {
            setManualFormOpen(false);
            setManualPaymentSaved(true);
          }}
        />
      ) : null}

      {data && data.counts.notChecked > 0 ? (
        <Card className="mb-4 border-fw-amber/40 bg-fw-amber-bg">
          <p className="text-fw-amber-text">
            {data.counts.notChecked}{' '}
            {data.counts.notChecked === 1 ? 'payment hasn’t' : 'payments haven’t'} been matched to
            students yet.
          </p>
          {can.runMatching ? (
            <button
              type="button"
              disabled={running}
              onClick={() => runMatching.mutate()}
              className="mt-3 min-h-11 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60"
            >
              {running ? 'Matching…' : 'Match them now'}
            </button>
          ) : null}
        </Card>
      ) : running ? (
        <p className="mb-4 text-fw-muted" role="status">
          Matching payments to students…
        </p>
      ) : null}

      <nav aria-label="Filter payments" className="mb-4 flex gap-2 overflow-x-auto">
        {TABS.map((tab) => {
          const count =
            tab.status === 'TO_CONFIRM'
              ? data?.counts.toConfirm
              : tab.status === 'MATCHED'
                ? data?.counts.matched
                : undefined;
          const active = tab.status === status;
          return (
            <button
              key={tab.status}
              type="button"
              aria-pressed={active}
              onClick={() => update({ status: tab.status === 'ALL' ? '' : tab.status, page: '' })}
              className={`min-h-11 shrink-0 rounded-full px-4 font-medium ${active ? 'bg-fw-green-700 text-white' : 'border border-fw-line bg-fw-surface text-fw-ink'}`}
            >
              {tab.label}
              {count !== undefined ? ` (${count})` : ''}
            </button>
          );
        })}
      </nav>
      {importId ? (
        <button
          type="button"
          onClick={() => update({ importId: '', page: '' })}
          className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
        >
          Show payments from all statements
        </button>
      ) : null}

      {isPending ? (
        <Loading what="payments" />
      ) : error ? (
        <ErrorMessage error={error} />
      ) : data.total === 0 ? (
        <Card>
          <p>
            {status === 'TO_CONFIRM'
              ? 'Nothing to confirm. Every payment is matched.'
              : 'No payments here yet.'}
          </p>
          {status === 'ALL' ? (
            <Link
              to="../statements"
              relative="path"
              className="mt-2 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
            >
              Upload a bank statement
            </Link>
          ) : null}
        </Card>
      ) : (
        <>
          <p className="mb-3 text-fw-muted" aria-live="polite">
            {data.total.toLocaleString('en-NG')} {data.total === 1 ? 'payment' : 'payments'},
            totalling <Money kobo={data.totalKobo} />
            {isFetching ? ' · updating…' : ''}
          </p>
          <ul className="flex flex-col gap-3">
            {data.items.map((t) => (
              <li key={t.id}>
                <Link
                  to={t.id}
                  className="block rounded-2xl border border-fw-line bg-fw-surface p-4 hover:border-fw-green-700"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{t.senderName ?? 'Sender not shown'}</p>
                      <p className="truncate text-fw-muted">{t.narration}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <Money kobo={t.amountKobo} className="text-lg font-semibold" />
                      <p className="text-sm text-fw-muted">{formatLongDate(t.valueDate)}</p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${STATUS_STYLE[t.status]}`}
                    >
                      {STATUS_WORD[t.status]}
                    </span>
                    <span className="text-sm text-fw-ink">
                      {t.status === 'TO_CONFIRM' ? t.whatToCheck : appliedSentence(t)}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => update({ page: String(page - 1) })}
                className={PAGER}
              >
                Previous
              </button>
              <span className="text-fw-muted">
                Page {page} of {pages}
              </span>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => update({ page: String(page + 1) })}
                className={PAGER}
              >
                Next
              </button>
            </nav>
          ) : null}
        </>
      )}
    </>
  );
}

const PAGER =
  'min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 disabled:opacity-40';
