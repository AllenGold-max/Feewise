import {
  DATE_FORMATS,
  formatDateRange,
  type ColumnInfo,
  type ImportDetail,
  type ImportSummary,
} from '@feewise/shared';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle, SectionTitle } from '../components/ui';
import {
  useAbilities,
  useConfirmImport,
  useImportDetail,
  useImportPreview,
  useImportStatus,
} from '../lib/api';
import {
  dateFormatLabel,
  importHeadline,
  SKIP_REASON_SHORT,
  skippedSentence,
} from '../lib/import-labels';
import { emptyForm, formFromMapping, mappingFromForm, type MappingForm } from '../lib/mapping-form';

export function StatementImportPage() {
  const { slug = '', importId = '' } = useParams();
  const status = useImportStatus(slug, importId);

  const back = (
    <Link
      to=".."
      relative="path"
      className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
    >
      ← All statements
    </Link>
  );
  if (status.isPending) return <Loading what="the statement" />;
  if (status.error)
    return (
      <>
        {back}
        <ErrorMessage error={status.error} />
      </>
    );

  const s = status.data;
  return (
    <>
      {back}
      {s.status === 'NEEDS_MAPPING' || s.status === 'UPLOADED' ? (
        <MapColumns slug={slug} importId={importId} />
      ) : (
        <ImportResult summary={s} />
      )}
    </>
  );
}

function ImportResult({ summary: s }: { summary: ImportSummary }) {
  const running = s.status === 'QUEUED' || s.status === 'PROCESSING';
  return (
    <>
      <PageTitle
        title={
          running
            ? 'Importing your statement'
            : s.status === 'DONE'
              ? 'Statement imported'
              : 'This statement didn’t import'
        }
      />
      <Card
        className={
          s.status === 'DONE'
            ? 'border-fw-ok/30 bg-fw-ok-bg'
            : s.status === 'FAILED'
              ? 'border-fw-clay/30 bg-fw-clay-bg'
              : ''
        }
      >
        <p className="text-lg font-semibold" role="status" aria-live="polite">
          {importHeadline(s)}
        </p>
        {running ? (
          <p className="mt-1 text-fw-muted">
            This usually takes a few seconds. You can leave this page.
          </p>
        ) : null}
        {s.status === 'FAILED' ? (
          <p className="mt-1">
            Please try uploading the file again. If it keeps happening, let us know.
          </p>
        ) : null}
        {s.status === 'DONE' && s.creditsCount > 0 ? (
          <p className="mt-1">Feewise is matching them to students now.</p>
        ) : null}
        {s.status === 'DONE' ? (
          <ul className="mt-3 flex flex-col gap-1 text-fw-ink">
            {s.debitsSkipped > 0 ? (
              <li>
                {s.debitsSkipped} payments out were skipped. Feewise only keeps money coming in.
              </li>
            ) : null}
            {s.duplicatesSkipped > 0 && s.creditsCount > 0 ? (
              <li>
                {s.duplicatesSkipped} were already in Feewise from an earlier upload, so they
                weren’t added again.
              </li>
            ) : null}
            {s.skippedRows.map((row) => (
              <li key={row.reason}>{skippedSentence(row)}</li>
            ))}
          </ul>
        ) : null}
      </Card>
      {s.status === 'DONE' ? (
        <Link
          to={`../../payments?importId=${s.id}`}
          relative="path"
          className="mt-6 flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 sm:inline-flex"
        >
          See the payments
        </Link>
      ) : null}
    </>
  );
}

function MapColumns({ slug, importId }: { slug: string; importId: string }) {
  const detail = useImportDetail(slug, importId);
  if (detail.isPending) return <Loading what="the statement" />;
  if (detail.error) return <ErrorMessage error={detail.error} />;
  if (detail.data.headerRowIndex === null) {
    return (
      <>
        <PageTitle title="We couldn’t read this statement" />
        <Card>
          <p>We couldn’t find the column headings (like Date, Remarks and Credit) in this file.</p>
          <p className="mt-2 text-fw-muted">
            Please check it’s the school account’s statement, downloaded as Excel or CSV, and upload
            it again.
          </p>
        </Card>
      </>
    );
  }
  return <MappingEditor slug={slug} importId={importId} detail={detail.data} />;
}

function MappingEditor({
  slug,
  importId,
  detail,
}: {
  slug: string;
  importId: string;
  detail: ImportDetail;
}) {
  const [form, setForm] = useState<MappingForm>(() =>
    detail.suggestedMapping
      ? formFromMapping(detail.suggestedMapping)
      : emptyForm(detail.headerRowIndex ?? 0),
  );
  const [bankName, setBankName] = useState(detail.suggestedBankName ?? '');
  const [remember, setRemember] = useState(true);
  const set = (changes: Partial<MappingForm>) => setForm((f) => ({ ...f, ...changes }));

  // Preview only after the bursar stops changing things for a moment.
  const mapping = useMemo(() => mappingFromForm(form), [form]);
  const [settled, setSettled] = useState(mapping);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(mapping), 300);
    return () => clearTimeout(timer);
  }, [mapping]);
  const preview = useImportPreview(slug, importId, settled);
  const confirm = useConfirmImport(slug, importId);
  const { can } = useAbilities(slug);

  const columns = detail.columns;
  const canImport =
    mapping !== null &&
    bankName.trim().length >= 2 &&
    (preview.data?.creditCount ?? 0) > 0 &&
    !preview.isFetching;

  return (
    <>
      <PageTitle
        title="Check the columns"
        subtitle="Tell Feewise where to find each detail. The preview updates as you go."
      />
      {detail.mappingSource === 'REMEMBERED' ? (
        <Notice tone="ok">
          We’ve seen this layout before
          {detail.suggestedBankName ? ` (${detail.suggestedBankName})` : ''}, so the columns are
          filled in. Check the preview, then import.
        </Notice>
      ) : detail.mappingSource === 'GUESSED' ? (
        <Notice tone="info">
          We’ve matched the columns from their names. Please check them before importing.
        </Notice>
      ) : (
        <Notice tone="warn">
          We couldn’t match the columns by their names. Please choose them below.
        </Notice>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <Card>
          <div className="flex flex-col gap-4">
            <Field label="Bank">
              <input
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. GTBank"
                className={INPUT}
              />
            </Field>
            <ColumnSelect
              label="Date of payment"
              required
              columns={columns}
              value={form.date}
              onChange={(date) => set({ date })}
            />
            <Field label="How dates are written">
              <select
                value={form.dateFormat}
                onChange={(e) => set({ dateFormat: e.target.value as MappingForm['dateFormat'] })}
                className={INPUT}
              >
                {DATE_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {dateFormatLabel(f)}
                  </option>
                ))}
              </select>
            </Field>
            <ColumnSelect
              label="Description (narration)"
              required
              columns={columns}
              value={form.narration}
              onChange={(narration) => set({ narration })}
            />
            <Field label="How amounts are shown">
              <select
                value={form.style}
                onChange={(e) => set({ style: e.target.value as MappingForm['style'] })}
                className={INPUT}
              >
                <option value="SPLIT">Separate columns for money in and money out</option>
                <option value="SIGNED">One amount column (minus means money out)</option>
                <option value="TYPE">One amount column, and a CR/DR column</option>
              </select>
            </Field>
            {form.style === 'SPLIT' ? (
              <>
                <ColumnSelect
                  label="Money in (credits)"
                  required
                  columns={columns}
                  value={form.credit}
                  onChange={(credit) => set({ credit })}
                />
                <ColumnSelect
                  label="Money out (debits)"
                  columns={columns}
                  value={form.debit}
                  onChange={(debit) => set({ debit })}
                />
              </>
            ) : (
              <ColumnSelect
                label="Amount"
                required
                columns={columns}
                value={form.amount}
                onChange={(amount) => set({ amount })}
              />
            )}
            {form.style === 'TYPE' ? (
              <ColumnSelect
                label="CR / DR column"
                required
                columns={columns}
                value={form.type}
                onChange={(type) => set({ type })}
              />
            ) : null}
            <ColumnSelect
              label="Sender’s name"
              columns={columns}
              value={form.sender}
              onChange={(sender) => set({ sender })}
              hint="Leave empty if it’s part of the description."
            />
            <ColumnSelect
              label="Reference"
              columns={columns}
              value={form.reference}
              onChange={(reference) => set({ reference })}
            />
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <PreviewPanel preview={preview} complete={mapping !== null} />
          <Card>
            <label className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="size-5 accent-fw-green-700"
              />
              <span>
                Remember these columns for the next {bankName.trim() || 'statement'} with this
                layout
              </span>
            </label>
            <button
              type="button"
              disabled={!canImport || confirm.isPending || !can.upload}
              onClick={() =>
                mapping && confirm.mutate({ mapping, bankName: bankName.trim(), remember })
              }
              className="mt-3 min-h-11 w-full rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-50"
            >
              {confirm.isPending
                ? 'Starting the import…'
                : preview.data && mapping
                  ? `Import ${preview.data.creditCount} ${preview.data.creditCount === 1 ? 'payment' : 'payments'}`
                  : 'Import'}
            </button>
            {!can.upload ? (
              <p className="mt-2 text-sm text-fw-muted">Your bursar imports statements.</p>
            ) : bankName.trim().length < 2 ? (
              <p className="mt-2 text-sm text-fw-muted">Add the bank’s name to continue.</p>
            ) : null}
            {confirm.error ? (
              <div className="mt-3">
                <ErrorMessage error={confirm.error} />
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </>
  );
}

function PreviewPanel({
  preview,
  complete,
}: {
  preview: ReturnType<typeof useImportPreview>;
  complete: boolean;
}) {
  if (!complete) {
    return (
      <Card>
        <p className="text-fw-muted">
          Choose the date, description and money-in columns to see a preview.
        </p>
      </Card>
    );
  }
  if (preview.isPending) return <Loading what="the preview" />;
  if (preview.error) return <ErrorMessage error={preview.error} />;
  const p = preview.data;

  return (
    <Card className={preview.isFetching ? 'opacity-70' : ''}>
      <SectionTitle>Preview</SectionTitle>
      {p.creditCount === 0 ? (
        <p className="font-semibold text-fw-clay">
          No payments in were found with these columns. Check the money-in column.
        </p>
      ) : (
        <p className="text-lg">
          <strong>
            {p.creditCount} {p.creditCount === 1 ? 'payment' : 'payments'} in
          </strong>
          , totalling <Money kobo={p.creditTotalKobo} className="font-semibold" />
          {p.periodStart && p.periodEnd ? `, ${formatDateRange(p.periodStart, p.periodEnd)}` : ''}.
        </p>
      )}
      <ul className="mt-2 flex flex-col gap-1 text-fw-muted">
        {p.debitCount > 0 ? (
          <li>{p.debitCount} payments out will be skipped. Feewise only keeps money coming in.</li>
        ) : null}
        {p.skipped.map((s) => (
          <li key={s.reason}>{skippedSentence(s)} These rows will be skipped.</li>
        ))}
      </ul>
      {p.dateAmbiguous ? (
        <div className="mt-3 rounded-xl bg-fw-amber-bg p-3 text-fw-amber-text">
          These dates could be day-first or month-first. Check that the dates below look right.
        </div>
      ) : null}

      <p className="mt-4 mb-2 text-sm font-medium text-fw-muted">
        The first {p.rows.length} rows, as Feewise reads them
      </p>
      <ul className="flex flex-col divide-y divide-fw-line">
        {p.rows.map((r) => (
          <li key={r.rowNumber} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate">
                {r.narration || <span className="text-fw-muted">(no description)</span>}
              </p>
              <p className="text-sm text-fw-muted">
                Row {r.rowNumber}
                {r.date
                  ? ` · ${r.date}${r.time && r.time !== '00:00:00' ? ` ${r.time.slice(0, 5)}` : ''}`
                  : ''}
                {r.sender ? ` · from ${r.sender}` : ''}
              </p>
            </div>
            <div className="shrink-0 text-right">
              {r.problem ? (
                <span className="text-sm font-medium text-fw-clay">
                  {SKIP_REASON_SHORT[r.problem]}
                </span>
              ) : r.amountKobo !== null ? (
                <>
                  <Money
                    kobo={r.amountKobo}
                    className={r.direction === 'IN' ? 'font-semibold text-fw-ok' : 'text-fw-muted'}
                  />
                  <p className="text-sm text-fw-muted">
                    {r.direction === 'IN' ? 'in' : 'out, skipped'}
                  </p>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const INPUT =
  'min-h-11 w-full rounded-xl border border-fw-line bg-fw-surface px-3 focus:outline-2 focus:outline-fw-green-700';

function Field({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-medium">{label}</span>
      {children}
      {hint ? <span className="text-sm text-fw-muted">{hint}</span> : null}
    </label>
  );
}

function ColumnSelect({
  label,
  columns,
  value,
  onChange,
  required = false,
  hint,
}: {
  label: string;
  columns: ColumnInfo[];
  value: number | null;
  onChange: (value: number | null) => void;
  required?: boolean;
  hint?: string;
}) {
  return (
    <Field label={required ? label : `${label} (optional)`} hint={hint}>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className={INPUT}
      >
        <option value="">{required ? 'Choose a column' : 'None'}</option>
        {columns.map((c) => (
          <option key={c.index} value={c.index}>
            {c.label}
            {c.samples[0] ? `: e.g. ${c.samples[0].slice(0, 30)}` : ''}
          </option>
        ))}
      </select>
    </Field>
  );
}

function Notice({ tone, children }: { tone: 'ok' | 'info' | 'warn'; children: ReactNode }) {
  const style =
    tone === 'ok'
      ? 'bg-fw-ok-bg text-fw-green-900'
      : tone === 'warn'
        ? 'bg-fw-amber-bg text-fw-amber-text'
        : 'bg-fw-surface text-fw-ink border border-fw-line';
  return <p className={`rounded-2xl p-4 ${style}`}>{children}</p>;
}
