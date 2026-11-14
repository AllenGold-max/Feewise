import { useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle } from '../components/ui';
import { useAbilities, useImports, useUploadStatement } from '../lib/api';
import { importHeadline } from '../lib/import-labels';

const STATUS_STYLE: Record<string, string> = {
  DONE: 'bg-fw-ok-bg text-fw-ok',
  NEEDS_MAPPING: 'bg-fw-amber-bg text-fw-amber-text',
  UPLOADED: 'bg-fw-amber-bg text-fw-amber-text',
  QUEUED: 'bg-fw-cream text-fw-muted',
  PROCESSING: 'bg-fw-cream text-fw-muted',
  FAILED: 'bg-fw-clay-bg text-fw-clay',
};
const STATUS_WORD: Record<string, string> = {
  DONE: 'Imported',
  NEEDS_MAPPING: 'Check columns',
  UPLOADED: 'Check columns',
  QUEUED: 'Importing',
  PROCESSING: 'Importing',
  FAILED: 'Didn’t import',
};

export function StatementsPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const imports = useImports(slug);
  const upload = useUploadStatement(slug);
  const { can } = useAbilities(slug);
  const [dragging, setDragging] = useState(false);

  const onFile = (file: File | undefined) => {
    if (!file) return;
    upload.mutate(file, { onSuccess: (detail) => navigate(detail.id) });
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    onFile(event.dataTransfer.files[0]);
  };

  return (
    <>
      <PageTitle
        title="Bank statements"
        subtitle="Upload the school account’s statement and Feewise will read every payment that came in."
      />

      {can.upload ? (
        <Card
          className={`mb-6 transition-colors ${dragging ? 'border-fw-green-700 bg-fw-cream' : ''}`}
        >
          <p className="font-semibold">Upload a statement</p>
          <p className="mt-1 text-fw-muted">
            Download it from your bank as Excel (.xlsx) or CSV. Payments out are skipped: Feewise
            only keeps money coming in.
          </p>
          <div
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (!(
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              )) {
                setDragging(false);
              }
            }}
            onDrop={onDrop}
            className="mt-4 rounded-xl border border-dashed border-fw-line p-4 text-center text-fw-muted"
          >
            Drop an Excel or CSV statement here, or choose a file below.
          </div>
          <input
            ref={input}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            disabled={upload.isPending}
            onClick={() => input.current?.click()}
            className="mt-4 min-h-11 w-full rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60 sm:w-auto"
          >
            {upload.isPending ? 'Reading the file…' : 'Choose a statement file'}
          </button>
          {upload.error ? (
            <div className="mt-4">
              <ErrorMessage error={upload.error} />
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold">Uploaded statements</h2>
        <Link
          to="../payments"
          relative="path"
          className="inline-flex min-h-11 items-center font-semibold text-fw-green-700"
        >
          See all payments
        </Link>
      </div>
      {imports.isPending ? (
        <Loading what="statements" />
      ) : imports.error ? (
        <ErrorMessage error={imports.error} />
      ) : imports.data.length === 0 ? (
        <Card>
          <p className="text-fw-muted">No statements yet.</p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {imports.data.map((imp) => (
            <li key={imp.id}>
              <Link
                to={imp.id}
                className="block rounded-2xl border border-fw-line bg-fw-surface p-4 hover:border-fw-green-700"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold">{importHeadline(imp)}</p>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-medium ${STATUS_STYLE[imp.status]}`}
                  >
                    {STATUS_WORD[imp.status]}
                  </span>
                </div>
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
