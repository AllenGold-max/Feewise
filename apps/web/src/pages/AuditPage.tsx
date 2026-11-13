import { useParams, useSearchParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle } from '../components/ui';
import { useAuditLog } from '../lib/api';

// Plain-English names for the actions people look for most; anything else shows its code.
const ACTION_WORDS: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'statement.upload': 'Uploaded a statement',
  'statement.import': 'Imported a statement',
  'auth.login_failed': 'Sign-in failed',
  'statement.confirm': 'Confirmed a statement’s columns',
  'matching.run': 'Matched payments',
  'transfer.view': 'Viewed a payment',
  'transfer.confirm': 'Confirmed a transfer',
  'transfer.not_a_fee': 'Marked a transfer as not school fees',
  'transfer.duplicate': 'Marked a transfer as a duplicate',
  'payer.remember': 'Remembered a payer',
  'transfer.reopen': 'Undid a decision',
  'student.view': 'Viewed a student',
  'debtors.view': 'Viewed who still owes',
  'reminders.view': 'Viewed reminders',
  'report.request': 'Made a report',
  'report.view': 'Viewed a report',
  'report.download_pdf': 'Downloaded a report PDF',
  'report.download_xlsx': 'Downloaded the who-owes spreadsheet',
  'invite.create': 'Invited someone',
  'invite.accept': 'Accepted an invite',
  'invite.revoke': 'Cancelled an invite',
  'member.remove': 'Removed someone',
  'people.view': 'Viewed people',
  'audit.view': 'Viewed the audit log',
  'school.delete_request': 'Asked to delete the school',
  'school.delete_cancel': 'Cancelled the deletion request',
  'school.delete_confirm': 'Confirmed deleting the school',
  'file.retention_delete': 'Deleted old statement files',
  'operator.access_request': 'Asked for access',
  'operator.access_approve': 'Approved an operator’s access',
  'operator.access_decline': 'Declined an operator’s access',
  'operator.access_remove': 'Removed an operator’s access',
  'operator.assign': 'Assigned an operator',
  'school.create': 'Set up the school',
  'roster.upload': 'Uploaded a student list',
  'roster.view': 'Viewed a student list',
  'roster.confirm': 'Confirmed a student list’s columns',
  'roster.import': 'Imported a student list',
  'auth.password_change': 'Changed their password',
};

const FILTERS = [
  ['', 'Everything'],
  ['report.download_xlsx', 'Spreadsheet downloads'],
  ['reminders.view', 'Reminders viewed'],
  ['student.view', 'Students viewed'],
  ['member.remove', 'People removed'],
] as const;

export function AuditPage() {
  const { slug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const action = params.get('action') ?? '';
  const byOperator = params.get('by') === 'operator';
  const log = useAuditLog(slug, page, action, byOperator);
  const pages = log.data ? Math.max(1, Math.ceil(log.data.total / log.data.pageSize)) : 1;
  const go = (next: Record<string, string>) =>
    setParams(
      { ...(action ? { action } : {}), ...(byOperator ? { by: 'operator' } : {}), ...next },
      { replace: true },
    );
  const chip = (active: boolean) =>
    `min-h-11 shrink-0 rounded-full px-4 font-medium ${active ? 'bg-fw-green-700 text-white' : 'border border-fw-line bg-fw-surface text-fw-ink'}`;

  return (
    <>
      <PageTitle
        title="Audit log"
        subtitle="Who viewed or changed what in this school, newest first, including everything Feewise operators did. It holds IDs and actions, never names, phones or amounts."
      />
      <nav aria-label="Filter the audit log" className="mb-4 flex gap-2 overflow-x-auto">
        <button
          type="button"
          aria-pressed={byOperator}
          onClick={() => setParams({ by: 'operator' }, { replace: true })}
          className={chip(byOperator)}
        >
          By Feewise operators
        </button>
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={!byOperator && action === value}
            onClick={() => setParams(value ? { action: value } : {}, { replace: true })}
            className={chip(!byOperator && action === value)}
          >
            {label}
          </button>
        ))}
      </nav>

      {log.isPending ? (
        <Loading what="the audit log" />
      ) : log.error ? (
        <ErrorMessage error={log.error} />
      ) : log.data.items.length === 0 ? (
        <Card>Nothing here yet.</Card>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {log.data.items.map((e) => (
              <li key={e.id} className="rounded-2xl border border-fw-line bg-fw-surface p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold">{ACTION_WORDS[e.action] ?? e.action}</p>
                  <time className="text-sm text-fw-muted" dateTime={e.at}>
                    {new Date(e.at).toLocaleString('en-NG', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'Africa/Lagos',
                    })}
                  </time>
                </div>
                <p className="text-fw-muted">
                  {e.byOperator ? (
                    <span className="mr-2 rounded-full bg-fw-amber-bg px-2 py-0.5 text-sm font-semibold text-fw-amber-text">
                      Feewise operator
                    </span>
                  ) : null}
                  {e.actorName ?? 'Feewise (automatic)'}
                  {e.entityId ? ` · ${e.entityType} ${e.entityId.slice(0, 8)}` : ''}
                  {Object.keys(e.meta).length > 0
                    ? ` · ${Object.entries(e.meta)
                        .map(([k, v]) => `${k}: ${String(v)}`)
                        .join(', ')}`
                    : ''}
                </p>
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => go({ page: String(page - 1) })}
                className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 disabled:opacity-40"
              >
                Newer
              </button>
              <span className="text-fw-muted">
                Page {page} of {pages}
              </span>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => go({ page: String(page + 1) })}
                className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 disabled:opacity-40"
              >
                Older
              </button>
            </nav>
          ) : null}
        </>
      )}
    </>
  );
}
