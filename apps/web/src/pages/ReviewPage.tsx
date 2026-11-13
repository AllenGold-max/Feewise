import {
  formatLongDate,
  formatNaira,
  type DecisionResult,
  type ReviewDecision,
} from '@feewise/shared';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { SplitEditor } from '../components/SplitEditor';
import { Card, ErrorMessage, Loading, Money, PageTitle } from '../components/ui';
import { useAbilities, useDecide, useReopen, useTransfer, useTransfers } from '../lib/api';

type Done = { transferId: string; sentence: string };

export function ReviewPage() {
  const { slug = '' } = useParams();
  const list = useTransfers(slug, { importId: '', status: 'TO_CONFIRM', page: 1 });
  const [skipped, setSkipped] = useState<string[]>([]);
  const [last, setLast] = useState<Done | null>(null);
  const reopen = useReopen(slug);
  const { can } = useAbilities(slug);

  if (list.isPending) return <Loading what="transfers to confirm" />;
  if (list.error) return <ErrorMessage error={list.error} />;

  const queue = list.data.items;
  const waiting = queue.filter((t) => !skipped.includes(t.id));
  const current = waiting[0] ?? (skipped.length > 0 ? queue[0] : undefined);
  const total = list.data.counts.toConfirm;

  return (
    <>
      <PageTitle
        title="Transfers to confirm"
        subtitle={
          total === 0
            ? undefined
            : `${total} ${total === 1 ? 'transfer needs' : 'transfers need'} a person to check. Newest first.`
        }
      />

      {!can.decide && total > 0 ? (
        <Card>
          <p>
            Your bursar confirms these. You can see each one and what Feewise suggests, but not
            change it.
          </p>
          <Link
            to="../payments?status=TO_CONFIRM"
            relative="path"
            className="mt-2 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
          >
            See the transfers waiting
          </Link>
        </Card>
      ) : null}

      {!can.decide ? null : last ? (
        <div
          className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-fw-ink p-4 text-white"
          role="status"
        >
          <span>{last.sentence}</span>
          <button
            type="button"
            disabled={reopen.isPending}
            onClick={() => reopen.mutate(last.transferId, { onSuccess: () => setLast(null) })}
            className="min-h-11 shrink-0 rounded-xl px-4 font-semibold underline"
          >
            {reopen.isPending ? 'Undoing…' : 'Undo'}
          </button>
        </div>
      ) : null}

      {!can.decide && total > 0 ? null : !current ? (
        <Card className="border-fw-ok/30 bg-fw-ok-bg">
          <p className="text-lg font-semibold">Nothing to confirm. Every payment is matched.</p>
          <Link
            to="../payments"
            relative="path"
            className="mt-2 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
          >
            See all payments
          </Link>
        </Card>
      ) : (
        <>
          <p className="mb-2 text-sm text-fw-muted">
            {queue.indexOf(current) + 1} of {queue.length}
            {skipped.length > 0 ? ` · ${skipped.length} left for later` : ''}
          </p>
          <ReviewCard
            key={current.id}
            slug={slug}
            transferId={current.id}
            onDecided={(done) => {
              setLast(done);
              setSkipped((s) => s.filter((id) => id !== current.id));
            }}
            onSkip={() => setSkipped((s) => (waiting.length <= 1 ? [] : [...s, current.id]))}
          />
        </>
      )}
    </>
  );
}

function ReviewCard({
  slug,
  transferId,
  onDecided,
  onSkip,
}: {
  slug: string;
  transferId: string;
  onDecided: (d: Done) => void;
  onSkip: () => void;
}) {
  const detail = useTransfer(slug, transferId);
  const decide = useDecide(slug);
  const [mode, setMode] = useState<'choose' | 'split'>('choose');
  const [picked, setPicked] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);

  if (detail.isPending) return <Loading what="the transfer" />;
  if (detail.error) return <ErrorMessage error={detail.error} />;
  const t = detail.data;
  const suggestion = t.suggestion;
  const students = suggestion?.action === 'APPLY' ? suggestion.students : [];
  const split = suggestion?.split ?? [];

  const send = (decision: ReviewDecision, sentence: string) =>
    decide.mutate(
      { transferId: t.id, decision },
      {
        onSuccess: (result) =>
          onDecided({ transferId: t.id, sentence: sentence + rememberedNote(result) }),
      },
    );

  const applyTo = (
    allocations: Array<{ studentId: string; amountKobo: number }>,
    names: string[],
  ) =>
    send(
      { action: 'APPLY', allocations, remember: remember && Boolean(t.senderName) },
      `Confirmed for ${names.join(' and ')}.`,
    );

  // One clear default: the engine's split, its only candidate, or the child the bursar picked from the list.
  const single =
    students.length === 1 ? students[0]! : students.find((s) => s.studentId === picked);

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{t.senderName ?? 'Sender not shown'}</p>
          <p className="break-words text-fw-muted">{t.narration}</p>
          <p className="text-sm text-fw-muted">{formatLongDate(t.valueDate)}</p>
        </div>
        <Money kobo={t.amountKobo} className="shrink-0 text-2xl font-semibold" />
      </div>

      <div className="rounded-xl bg-fw-amber-bg p-3">
        <p className="font-semibold text-fw-amber-text">What to check</p>
        <p className="mt-1 text-fw-ink">{t.whatToCheck}</p>
        {t.duplicateOf ? (
          <p className="mt-2 text-sm text-fw-ink">
            The earlier one: <Money kobo={t.duplicateOf.amountKobo} /> on{' '}
            {formatLongDate(t.duplicateOf.valueDate)}
            {t.duplicateOf.postedAt
              ? ` at ${new Date(t.duplicateOf.postedAt).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })}`
              : ''}
            .
          </p>
        ) : null}
      </div>

      {mode === 'split' ? (
        <SplitEditor
          slug={slug}
          totalKobo={t.amountKobo}
          busy={decide.isPending}
          initial={(split.length > 0
            ? split
            : students.slice(0, 1).map((s) => ({ ...s, amountKobo: t.amountKobo }))
          ).map((s) => ({
            studentId: s.studentId,
            name: s.name,
            className: s.className,
            balanceKobo:
              students.find((x) => x.studentId === s.studentId)?.balanceKobo ?? s.amountKobo,
            amountText: formatNaira(s.amountKobo, { kobo: true }).replace('₦', ''),
          }))}
          onCancel={() => setMode('choose')}
          onDone={(allocations) =>
            applyTo(
              allocations,
              allocations.map(
                (a) =>
                  split.find((s) => s.studentId === a.studentId)?.name ??
                  students.find((s) => s.studentId === a.studentId)?.name ??
                  'the child',
              ),
            )
          }
        />
      ) : (
        <>
          {split.length > 1 ? (
            <div>
              <p className="font-semibold">Suggested split</p>
              <ul className="mt-1 flex flex-col gap-1">
                {split.map((s) => (
                  <li key={s.studentId} className="flex justify-between gap-3">
                    <span>
                      {s.name}
                      {s.className ? <span className="text-fw-muted"> · {s.className}</span> : null}
                    </span>
                    <Money kobo={s.amountKobo} />
                  </li>
                ))}
              </ul>
            </div>
          ) : students.length > 1 ? (
            <fieldset>
              <legend className="font-semibold">Which child is it for?</legend>
              <div className="mt-2 flex flex-col gap-2">
                {students.map((s) => (
                  <label
                    key={s.studentId}
                    className="flex min-h-11 items-center gap-3 rounded-xl border border-fw-line px-3"
                  >
                    <input
                      type="radio"
                      name="child"
                      checked={picked === s.studentId}
                      onChange={() => setPicked(s.studentId)}
                      className="size-5 accent-fw-green-700"
                    />
                    <span className="flex-1">
                      {s.name}
                      {s.className ? <span className="text-fw-muted"> · {s.className}</span> : null}
                    </span>
                    <span className="text-sm text-fw-muted">
                      owes <Money kobo={s.balanceKobo} />
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : students.length === 1 ? (
            <p>
              Likely for <strong>{students[0]!.name}</strong>
              {students[0]!.className ? ` (${students[0]!.className})` : ''}, who owes{' '}
              <Money kobo={students[0]!.balanceKobo} />.
            </p>
          ) : null}

          {t.senderName &&
          suggestion?.action !== 'NOT_A_FEE' &&
          suggestion?.action !== 'DUPLICATE' ? (
            <label className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="size-5 accent-fw-green-700"
              />
              <span>Remember this payer for next time</span>
            </label>
          ) : null}

          <div className="flex flex-col gap-2">
            {suggestion?.action === 'NOT_A_FEE' ? (
              <Primary
                onClick={() => send({ action: 'NOT_A_FEE' }, 'Marked as not school fees.')}
                busy={decide.isPending}
              >
                Yes, it’s not school fees
              </Primary>
            ) : suggestion?.action === 'DUPLICATE' ? (
              <Primary
                onClick={() =>
                  send(
                    { action: 'DUPLICATE', duplicateOfId: suggestion.duplicateOfId },
                    'Marked as a duplicate.',
                  )
                }
                busy={decide.isPending}
              >
                Yes, it’s a duplicate
              </Primary>
            ) : split.length > 1 ? (
              <Primary
                onClick={() =>
                  applyTo(
                    split.map((s) => ({ studentId: s.studentId, amountKobo: s.amountKobo })),
                    split.map((s) => s.name),
                  )
                }
                busy={decide.isPending}
              >
                Confirm this split
              </Primary>
            ) : single ? (
              <Primary
                onClick={() =>
                  applyTo(
                    [{ studentId: single.studentId, amountKobo: t.amountKobo }],
                    [single.name],
                  )
                }
                busy={decide.isPending}
              >
                Confirm for {single.name}
              </Primary>
            ) : null}

            <Secondary onClick={() => setMode('split')}>
              {students.length > 0 ? 'Choose different children' : 'Choose the children'}
            </Secondary>
            {suggestion?.action !== 'NOT_A_FEE' ? (
              <Secondary
                onClick={() => send({ action: 'NOT_A_FEE' }, 'Marked as not school fees.')}
              >
                It’s not school fees
              </Secondary>
            ) : null}
            {suggestion?.action === 'DUPLICATE' ? (
              <Secondary onClick={() => setMode('split')}>No, it’s a real payment</Secondary>
            ) : (
              <Secondary
                onClick={() =>
                  send({ action: 'DUPLICATE', duplicateOfId: null }, 'Marked as a duplicate.')
                }
              >
                It’s a duplicate
              </Secondary>
            )}
            <button
              type="button"
              onClick={onSkip}
              className="min-h-11 rounded-xl px-5 font-semibold text-fw-muted"
            >
              Leave for later
            </button>
          </div>
        </>
      )}

      {decide.error ? <ErrorMessage error={decide.error} /> : null}
    </Card>
  );
}

function rememberedNote(result: DecisionResult): string {
  return result.remembered.length > 0
    ? ` Feewise will remember “${result.remembered[0]}” next time.`
    : '';
}

function Primary({
  onClick,
  busy,
  children,
}: {
  onClick: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="min-h-11 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60"
    >
      {busy ? 'Saving…' : children}
    </button>
  );
}

function Secondary({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-ink hover:bg-fw-cream"
    >
      {children}
    </button>
  );
}
