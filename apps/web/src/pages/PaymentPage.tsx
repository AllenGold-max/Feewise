import { formatLongDate } from '@feewise/shared';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle, SectionTitle } from '../components/ui';
import { useAbilities, useReopen, useTransfer } from '../lib/api';
import { appliedSentence, STATUS_STYLE, STATUS_WORD } from '../lib/payment-labels';

const CHANNEL_WORD = {
  TRANSFER: 'Bank transfer',
  CASH: 'Cash deposit',
  POS: 'POS',
  OTHER: 'Other',
} as const;

export function PaymentPage() {
  const { slug = '', transferId = '' } = useParams();
  const { data: t, error, isPending } = useTransfer(slug, transferId);
  const reopen = useReopen(slug);
  const { can } = useAbilities(slug);

  const back = (
    <Link
      to=".."
      relative="path"
      className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
    >
      ← All payments
    </Link>
  );
  if (isPending) return <Loading what="the payment" />;
  if (error)
    return (
      <>
        {back}
        <ErrorMessage error={error} />
      </>
    );

  const time = t.postedAt
    ? new Date(t.postedAt).toLocaleTimeString('en-NG', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Africa/Lagos',
      })
    : null;
  return (
    <>
      {back}
      <PageTitle
        title={`${t.senderName ?? 'Payment'}`}
        subtitle={`${formatLongDate(t.valueDate)}${time ? ` at ${time}` : ''} · ${CHANNEL_WORD[t.channel]}`}
      />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <p className="text-fw-muted">Amount</p>
          <p className="font-display text-4xl font-semibold">
            <Money kobo={t.amountKobo} />
          </p>
          <p className="mt-3 text-fw-muted">As it appears on the statement</p>
          <p className="break-words">{t.narration}</p>
          {t.reference ? (
            <p className="mt-2 text-sm text-fw-muted">Reference {t.reference}</p>
          ) : null}
        </Card>

        <Card
          className={
            t.status === 'TO_CONFIRM'
              ? 'border-fw-amber/40 bg-fw-amber-bg'
              : t.status === 'MATCHED'
                ? 'border-fw-ok/30 bg-fw-ok-bg'
                : ''
          }
        >
          <span
            className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${STATUS_STYLE[t.status]}`}
          >
            {STATUS_WORD[t.status]}
          </span>
          {t.status === 'TO_CONFIRM' ? (
            <>
              <p className="mt-3 text-lg font-semibold text-fw-amber-text">What to check</p>
              <p className="mt-1 text-fw-ink">{t.whatToCheck}</p>
              {t.suggestion &&
              t.suggestion.students.length > 0 &&
              t.suggestion.action === 'APPLY' ? (
                <p className="mt-3">
                  Likely for:{' '}
                  <strong>
                    {t.suggestion.students
                      .map((s) => `${s.name}${s.className ? ` (${s.className})` : ''}`)
                      .join(', ')}
                  </strong>
                </p>
              ) : null}
              {t.suggestion && t.suggestion.split.length > 1 ? (
                <ul className="mt-2 flex flex-col gap-1">
                  {t.suggestion.split.map((a) => (
                    <li key={a.studentId} className="flex justify-between gap-3">
                      <span>{a.name}</span>
                      <Money kobo={a.amountKobo} />
                    </li>
                  ))}
                </ul>
              ) : null}
              <Link
                to="../../confirm"
                relative="path"
                className="mt-4 flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900"
              >
                Confirm it now
              </Link>
            </>
          ) : t.status === 'MATCHED' ? (
            <>
              <p className="mt-3 font-semibold">{appliedSentence(t)}</p>
              <ul className="mt-2 flex flex-col gap-1">
                {t.appliedTo.map((a) => (
                  <li key={a.studentId} className="flex justify-between gap-3">
                    <Link
                      to={`../../students/${a.studentId}`}
                      relative="path"
                      className="font-medium text-fw-green-700"
                    >
                      {a.name}
                      {a.className ? (
                        <span className="font-normal text-fw-muted"> · {a.className}</span>
                      ) : null}
                    </Link>
                    <Money kobo={a.amountKobo} />
                  </li>
                ))}
              </ul>
            </>
          ) : t.status === 'NOT_A_FEE' || t.status === 'DUPLICATE' ? (
            <p className="mt-3">
              {t.status === 'NOT_A_FEE'
                ? 'Marked as not school fees, so it doesn’t count towards any child.'
                : 'Marked as a duplicate of an earlier payment.'}
            </p>
          ) : (
            <p className="mt-3 text-fw-muted">This payment hasn’t been matched to students yet.</p>
          )}
          {t.decidedByPerson && can.decide ? (
            <button
              type="button"
              disabled={reopen.isPending}
              onClick={() => reopen.mutate(t.id)}
              className="mt-4 min-h-11 w-full rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-ink hover:bg-fw-cream disabled:opacity-60"
            >
              {reopen.isPending ? 'Undoing…' : 'Undo this decision'}
            </button>
          ) : null}
        </Card>
      </div>

      {t.reasons.length > 0 ? (
        <Card className="mt-4">
          <SectionTitle>Why</SectionTitle>
          {t.confidenceWord ? (
            <p className="mb-2 text-fw-muted">Feewise’s confidence: {t.confidenceWord}</p>
          ) : null}
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {t.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
