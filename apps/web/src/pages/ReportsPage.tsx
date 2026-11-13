import { formatLongDate, type ReportListItem } from '@feewise/shared';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle } from '../components/ui';
import { reportFileUrl, useAbilities, useReports, useRequestReport } from '../lib/api';

const STATUS_STYLE: Record<ReportListItem['status'], string> = {
  QUEUED: 'bg-fw-cream text-fw-muted',
  GENERATING: 'bg-fw-cream text-fw-muted',
  READY: 'bg-fw-ok-bg text-fw-ok',
  FAILED: 'bg-fw-clay-bg text-fw-clay',
};
const STATUS_WORD: Record<ReportListItem['status'], string> = {
  QUEUED: 'Being made',
  GENERATING: 'Being made',
  READY: 'Ready',
  FAILED: 'Couldn’t be made',
};

export function ReportsPage() {
  const { slug = '' } = useParams();
  const { can } = useAbilities(slug);
  const reports = useReports(slug);
  const request = useRequestReport(slug);

  return (
    <>
      <PageTitle
        title="Reports"
        subtitle="A Fee Reconciliation Report for the proprietor, a spreadsheet of who still owes for class teachers."
      />

      <Card className="mb-6">
        <p className="font-semibold">Make a report</p>
        <p className="mt-1 text-fw-muted">
          It covers every statement imported so far. Confirm the transfers waiting first, so every
          payment is counted.
        </p>
        <button
          type="button"
          disabled={request.isPending}
          onClick={() => request.mutate({})}
          className="mt-4 min-h-11 w-full rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60 sm:w-auto"
        >
          {request.isPending ? 'Starting…' : 'Make the report'}
        </button>
        {request.error ? (
          <div className="mt-4">
            <ErrorMessage error={request.error} />
          </div>
        ) : null}
      </Card>

      <h2 className="mb-3 text-xl font-semibold">Earlier reports</h2>
      {reports.isPending ? (
        <Loading what="reports" />
      ) : reports.error ? (
        <ErrorMessage error={reports.error} />
      ) : reports.data.length === 0 ? (
        <Card>
          <p className="text-fw-muted">No reports yet.</p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {reports.data.map((r) => (
            <li key={r.id}>
              <Card className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold">As of {formatLongDate(r.asOf)}</p>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-medium ${STATUS_STYLE[r.status]}`}
                  >
                    {STATUS_WORD[r.status]}
                  </span>
                </div>
                {r.headline ? <p className="mt-1">{r.headline}</p> : null}
                <p className="mt-1 text-sm text-fw-muted">
                  Made{' '}
                  {new Date(r.createdAt).toLocaleString('en-NG', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Africa/Lagos',
                  })}
                  {` · next report due ${formatLongDate(r.nextReportOn)}`}
                </p>
                {r.status === 'READY' ? (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <Link
                      to={r.id}
                      className="flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900"
                    >
                      Open
                    </Link>
                    {r.hasPdf ? (
                      <a
                        href={reportFileUrl(slug, r.id, 'pdf')}
                        className="flex min-h-11 items-center justify-center rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 hover:bg-fw-cream"
                      >
                        Download PDF
                      </a>
                    ) : null}
                    {r.hasXlsx && can.fullPhones ? (
                      <a
                        href={reportFileUrl(slug, r.id, 'xlsx')}
                        className="flex min-h-11 items-center justify-center rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 hover:bg-fw-cream"
                      >
                        Download spreadsheet
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
