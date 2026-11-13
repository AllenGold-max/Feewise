import {
  formatDateRange,
  formatLongDate,
  formatPercent,
  type ReportSnapshot,
} from '@feewise/shared';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle, SectionTitle } from '../components/ui';
import { reportFileUrl, useAbilities, useReport } from '../lib/api';

export function ReportPage() {
  const { slug = '', reportId = '' } = useParams();
  const { can } = useAbilities(slug);
  const { data, error, isPending } = useReport(slug, reportId);

  if (isPending) return <Loading what="the report" />;
  if (error) return <ErrorMessage error={error} />;
  const s = data.snapshot;
  if (!s) return <Card>This report is still being made. Check back in a minute.</Card>;

  return (
    <>
      <PageTitle
        title="Fee Reconciliation Report"
        subtitle={`${s.schoolName}, ${s.termLabel} · as of ${formatLongDate(s.asOf)}${s.statementPeriod ? ` · statements from ${formatDateRange(s.statementPeriod.start, s.statementPeriod.end)}` : ''}`}
      />
      <div className="mb-6 flex flex-col gap-2 sm:flex-row">
        <a
          href={reportFileUrl(slug, data.id, 'pdf')}
          className="flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900"
        >
          Download PDF
        </a>
        {can.fullPhones ? (
          <a
            href={reportFileUrl(slug, data.id, 'xlsx')}
            className="flex min-h-11 items-center justify-center rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 hover:bg-fw-cream"
          >
            Download spreadsheet for class teachers
          </a>
        ) : null}
      </div>

      <Summary s={s} />
      <ByClass s={s} />
      <Matching s={s} />

      <Card className="mt-6">
        <SectionTitle>Next steps</SectionTitle>
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          <li>
            {s.nextSteps.toConfirmCount > 0 ? (
              <>
                <Link
                  to="../../confirm"
                  relative="path"
                  className="font-semibold text-fw-green-700 hover:underline"
                >
                  Confirm the{' '}
                  {s.nextSteps.toConfirmCount === 1
                    ? 'transfer'
                    : `${s.nextSteps.toConfirmCount} transfers`}
                </Link>{' '}
                waiting, so every payment is counted.
              </>
            ) : (
              'All transfers have been checked.'
            )}
          </li>
          <li>
            {s.nextSteps.familiesToRemind > 0 ? (
              <>
                {can.fullPhones ? (
                  <Link
                    to="../../reminders"
                    relative="path"
                    className="font-semibold text-fw-green-700 hover:underline"
                  >
                    Send a reminder
                  </Link>
                ) : (
                  'The school sends a reminder'
                )}{' '}
                to the{' '}
                {s.nextSteps.familiesToRemind === 1
                  ? 'family'
                  : `${s.nextSteps.familiesToRemind} families`}{' '}
                who still owe.
              </>
            ) : (
              'No reminders are needed.'
            )}
          </li>
          <li>The next report is due on {formatLongDate(s.nextSteps.nextReportOn)}.</li>
        </ol>
      </Card>
    </>
  );
}

function Summary({ s }: { s: ReportSnapshot }) {
  const sum = s.summary;
  return (
    <Card>
      <SectionTitle>Summary</SectionTitle>
      <p className="mb-4 text-lg font-semibold">{s.headline}</p>
      <dl className="divide-y divide-fw-line">
        {[
          [
            `Fees expected (${sum.studentCount} students)`,
            <Money key="e" kobo={sum.expectedKobo} />,
          ],
          [
            `Collected (${formatPercent(sum.collectedBps)})`,
            <Money key="c" kobo={sum.collectedKobo} />,
          ],
          [
            `Still owed (${sum.owingCount} students)`,
            <Money key="o" kobo={sum.owedKobo} className="text-fw-clay" />,
          ],
          [
            'Paid in full · part paid · not paid yet',
            `${sum.paidInFullCount} · ${sum.partPaidCount} · ${sum.notPaidCount}`,
          ],
          [
            `Transfers waiting for confirmation (${sum.toConfirmCount})`,
            <Money key="t" kobo={sum.toConfirmKobo} />,
          ],
        ].map(([label, value]) => (
          <div key={String(label)} className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-fw-muted">{label}</dt>
            <dd className="money text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {sum.toConfirmCount > 0 && sum.couldReduceOwedKobo > 0 ? (
        <p className="mt-4 rounded-xl bg-fw-amber-bg p-3 text-fw-amber-text">
          Confirming the waiting transfers could reduce what is still owed by up to{' '}
          <Money kobo={sum.couldReduceOwedKobo} />.
        </p>
      ) : null}
    </Card>
  );
}

function ByClass({ s }: { s: ReportSnapshot }) {
  const max = Math.max(1, ...s.byClass.map((c) => c.owedKobo));
  return (
    <Card className="mt-6">
      <SectionTitle>Collection by class</SectionTitle>
      <p className="mb-4 text-fw-muted">What each class still owes, largest first.</p>
      <ul className="flex flex-col gap-3">
        {s.byClass.map((c) => (
          <li key={c.classId}>
            <div className="flex items-baseline justify-between gap-3">
              <span className={c.highlight ? 'font-semibold' : ''}>{c.name}</span>
              <span className="text-right">
                <Money kobo={c.owedKobo} className="font-semibold" />{' '}
                <span className="text-sm text-fw-muted">
                  · {formatPercent(c.collectedBps)} collected
                </span>
              </span>
            </div>
            <div className="mt-1 h-3 rounded-full bg-fw-cream" aria-hidden="true">
              <div
                className={`h-3 rounded-full ${c.highlight ? 'bg-fw-clay' : 'bg-fw-green-700/40'}`}
                style={{ width: `${(c.owedKobo / max) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Matching({ s }: { s: ReportSnapshot }) {
  const m = s.matching;
  return (
    <Card className="mt-6">
      <SectionTitle>How payments were matched</SectionTitle>
      <p className="mb-3">
        {m.matched} of {m.credits} payments ({formatPercent(m.matchedBps)}) were matched to
        students.
        {m.viaRememberedPayer > 0
          ? ` ${m.viaRememberedPayer} ${m.viaRememberedPayer === 1 ? 'was' : 'were'} recognised from a remembered payer.`
          : ''}
      </p>
      <dl className="divide-y divide-fw-line">
        {(
          [
            ['Paid directly for one student', m.direct],
            ['Paid in instalments', m.instalment],
            ['One transfer for brothers and sisters', m.sibling],
            ['Waiting for confirmation', m.waiting],
            ['Not school fees, or sent twice', m.notFeeOrDuplicate],
          ] as const
        ).map(([label, n]) => (
          <div key={label} className="flex justify-between gap-4 py-2">
            <dt className="text-fw-muted">{label}</dt>
            <dd className="money font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
