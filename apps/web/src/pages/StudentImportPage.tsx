import type { RosterImportSummary, RosterSkippedRows } from '@feewise/shared';
import { useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle } from '../components/ui';
import { useAbilities, useRosterImports, useUploadRoster } from '../lib/api';

export const ROSTER_SKIP_TEXT: Record<RosterSkippedRows['reason'], string> = {
  NO_NAME: 'had no first name and surname',
  NO_CLASS: 'had no class',
  UNKNOWN_CLASS: 'had a class this school doesn’t have',
  BAD_BALANCE: 'had arrears that weren’t an amount',
  DUPLICATE_ID: 'repeated a student ID already in the list',
};

export const rosterSkippedSentence = (s: RosterSkippedRows) =>
  `${s.count} ${s.count === 1 ? 'row' : 'rows'} ${ROSTER_SKIP_TEXT[s.reason]} (row${s.count === 1 ? '' : 's'} ${s.rowNumbers.join(', ')}${s.count > s.rowNumbers.length ? ', …' : ''}).`;

export function rosterHeadline(s: RosterImportSummary): string {
  if (s.status === 'DONE') {
    const parts = [
      s.studentsCreated > 0 ? `${s.studentsCreated} new students` : null,
      s.studentsUpdated > 0 ? `${s.studentsUpdated} updated` : null,
    ].filter(Boolean);
    return parts.length ? `Imported: ${parts.join(', ')}.` : 'Imported. Nothing needed changing.';
  }
  if (s.status === 'FAILED') return 'This list didn’t import.';
  if (s.status === 'QUEUED' || s.status === 'PROCESSING') return 'Importing the students…';
  return 'Waiting for you to check the columns.';
}

export function StudentImportPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const { can } = useAbilities(slug);
  const input = useRef<HTMLInputElement>(null);
  const imports = useRosterImports(slug);
  const upload = useUploadRoster(slug);

  if (!can.onboard) return <Card>Your Feewise operator imports the student list.</Card>;

  return (
    <>
      <Link
        to=".."
        relative="path"
        className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
      >
        ← Students
      </Link>
      <PageTitle
        title="Import the student list"
        subtitle="An Excel or CSV list from the school. Feewise creates the students, their parents and families, and puts each in a class for this term."
      />
      <Card className="mb-6">
        <p className="font-semibold">What the list needs</p>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-fw-muted">
          <li>Each student’s name (first name and surname, or one name column) and class.</li>
          <li>
            Parents’ names and phone numbers, if the school has them. Children who share a parent’s
            phone become one family.
          </li>
          <li>
            Optional: student ID, family code, arrears from last term, and Yes/No columns for
            extras.
          </li>
        </ul>
        <input
          ref={input}
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload.mutate(file, { onSuccess: (detail) => navigate(detail.id) });
          }}
        />
        <button
          type="button"
          disabled={upload.isPending}
          onClick={() => input.current?.click()}
          className="mt-4 min-h-11 w-full rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60 sm:w-auto"
        >
          {upload.isPending ? 'Reading the file…' : 'Choose the student list'}
        </button>
        {upload.error ? (
          <div className="mt-4">
            <ErrorMessage error={upload.error} />
          </div>
        ) : null}
      </Card>

      <h2 className="mb-3 text-xl font-semibold">Earlier lists</h2>
      {imports.isPending ? (
        <Loading what="earlier lists" />
      ) : imports.error ? (
        <ErrorMessage error={imports.error} />
      ) : imports.data.length === 0 ? (
        <Card>
          <p className="text-fw-muted">None yet.</p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {imports.data.map((imp) => (
            <li key={imp.id}>
              <Link
                to={imp.id}
                className="block rounded-2xl border border-fw-line bg-fw-surface p-4 hover:border-fw-green-700"
              >
                <p className="font-semibold">{rosterHeadline(imp)}</p>
                <p className="mt-1 text-fw-muted">
                  Uploaded{' '}
                  {new Date(imp.uploadedAt).toLocaleString('en-NG', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Africa/Lagos',
                  })}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
