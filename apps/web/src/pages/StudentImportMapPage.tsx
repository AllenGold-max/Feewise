import {
  formatNaira,
  type RosterImportDetail,
  type RosterMapping,
  type RosterPreview,
} from '@feewise/shared';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle, SectionTitle } from '../components/ui';
import {
  useConfirmRoster,
  useRosterImportDetail,
  useRosterImportStatus,
  useRosterPreview,
} from '../lib/api';
import { ROSTER_SKIP_TEXT, rosterHeadline, rosterSkippedSentence } from './StudentImportPage';

type ColumnKey =
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'fullName'
  | 'className'
  | 'studentId'
  | 'familyCode'
  | 'guardian1Name'
  | 'guardian1Phone'
  | 'guardian2Name'
  | 'guardian2Phone'
  | 'openingBalance';

const select = 'min-h-11 w-full rounded-xl border border-fw-line bg-fw-surface px-3';

export function StudentImportMapPage() {
  const { slug = '', importId = '' } = useParams();
  const status = useRosterImportStatus(slug, importId);
  const back = (
    <Link
      to=".."
      relative="path"
      className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
    >
      ← Student lists
    </Link>
  );
  if (status.isPending) return <Loading what="the student list" />;
  if (status.error)
    return (
      <>
        {back}
        <ErrorMessage error={status.error} />
      </>
    );

  const s = status.data;
  if (s.status === 'NEEDS_MAPPING' || s.status === 'UPLOADED') {
    return (
      <>
        {back}
        <Mapping slug={slug} importId={importId} />
      </>
    );
  }
  const running = s.status === 'QUEUED' || s.status === 'PROCESSING';
  return (
    <>
      {back}
      <PageTitle
        title={
          running
            ? 'Importing the students'
            : s.status === 'DONE'
              ? 'Student list imported'
              : 'This list didn’t import'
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
          {rosterHeadline(s)}
        </p>
        {s.status === 'DONE' && s.familiesCreated > 0 ? (
          <p className="mt-1">{s.familiesCreated} new families.</p>
        ) : null}
        {s.status === 'DONE' ? (
          <p className="mt-1">Feewise is matching any waiting payments to them now.</p>
        ) : null}
        {s.skippedRows.map((row) => (
          <p key={row.reason} className="mt-1">
            {rosterSkippedSentence(row)}
          </p>
        ))}
      </Card>
      {s.status === 'DONE' ? (
        <Link
          to="../.."
          relative="path"
          className="mt-6 flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 sm:inline-flex"
        >
          See the students
        </Link>
      ) : null}
    </>
  );
}

function Mapping({ slug, importId }: { slug: string; importId: string }) {
  const detail = useRosterImportDetail(slug, importId);
  if (detail.isPending) return <Loading what="the student list" />;
  if (detail.error) return <ErrorMessage error={detail.error} />;
  if (detail.data.headerRowIndex === null || !detail.data.suggestedMapping) {
    return (
      <>
        <PageTitle title="We couldn’t read this list" />
        <Card>
          <p>
            We couldn’t find column headings like “First name”, “Surname” and “Class” in this file.
          </p>
          <p className="mt-2 text-fw-muted">
            Add a heading row at the top of the list and upload it again.
          </p>
        </Card>
      </>
    );
  }
  return (
    <Editor
      slug={slug}
      importId={importId}
      detail={detail.data}
      initial={detail.data.suggestedMapping}
    />
  );
}

function Editor({
  slug,
  importId,
  detail,
  initial,
}: {
  slug: string;
  importId: string;
  detail: RosterImportDetail;
  initial: RosterMapping;
}) {
  const [mapping, setMapping] = useState<RosterMapping>(initial);
  const [groupByPhone, setGroupByPhone] = useState(true);
  const [remember, setRemember] = useState(true);
  const preview = useRosterPreview(slug, importId, mapping, groupByPhone);
  const confirm = useConfirmRoster(slug, importId);
  const set = (patch: Partial<RosterMapping>) => setMapping((m) => ({ ...m, ...patch }));

  const columnSelect = (key: ColumnKey, label: string, optional = true) => (
    <label className="flex flex-col gap-1">
      <span>{label}</span>
      <select
        value={mapping[key] ?? ''}
        onChange={(e) =>
          set({
            [key]: e.target.value === '' ? null : Number(e.target.value),
          } as Partial<RosterMapping>)
        }
        className={select}
      >
        {optional ? <option value="">Not in this list</option> : null}
        {detail.columns.map((c) => (
          <option key={c.index} value={c.index}>
            {c.label}
            {c.samples[0] ? ` (e.g. ${c.samples[0]})` : ''}
          </option>
        ))}
      </select>
    </label>
  );
  const itemColumn = (feeItemId: string) =>
    mapping.feeItems.find((f) => f.feeItemId === feeItemId)?.column ?? null;
  const setItemColumn = (feeItemId: string, column: number | null) =>
    set({
      feeItems: [
        ...mapping.feeItems.filter((f) => f.feeItemId !== feeItemId),
        ...(column === null ? [] : [{ feeItemId, column }]),
      ],
    });

  return (
    <>
      <PageTitle
        title="Check the columns"
        subtitle={
          detail.mappingSource === 'REMEMBERED'
            ? 'Feewise remembered this layout from the last list.'
            : 'Feewise has guessed which column is which. Check them against the preview.'
        }
      />
      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <div className="flex flex-col gap-4">
          <Card>
            <SectionTitle>Names</SectionTitle>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span>How are names written?</span>
                <select
                  value={mapping.nameMode}
                  onChange={(e) => set({ nameMode: e.target.value as RosterMapping['nameMode'] })}
                  className={select}
                >
                  <option value="SEPARATE">First name and surname in separate columns</option>
                  <option value="FULL">The whole name in one column</option>
                </select>
              </label>
              {mapping.nameMode === 'SEPARATE' ? (
                <>
                  {columnSelect('firstName', 'First name')}
                  {columnSelect('middleName', 'Middle name')}
                  {columnSelect('lastName', 'Surname')}
                </>
              ) : (
                <>
                  {columnSelect('fullName', 'Name')}
                  <label className="flex flex-col gap-1">
                    <span>Which comes first?</span>
                    <select
                      value={mapping.nameOrder}
                      onChange={(e) =>
                        set({ nameOrder: e.target.value as RosterMapping['nameOrder'] })
                      }
                      className={select}
                    >
                      <option value="FIRST_LAST">First name, then surname (Chioma Okafor)</option>
                      <option value="LAST_FIRST">Surname, then first name (Okafor Chioma)</option>
                    </select>
                  </label>
                </>
              )}
              {columnSelect('className', 'Class', false)}
              {columnSelect('studentId', 'Student ID')}
            </div>
          </Card>
          <Card>
            <SectionTitle>Parents and families</SectionTitle>
            <div className="flex flex-col gap-3">
              {columnSelect('guardian1Name', 'Parent or guardian')}
              {columnSelect('guardian1Phone', 'Their phone')}
              {columnSelect('guardian2Name', 'Second parent or guardian')}
              {columnSelect('guardian2Phone', 'Their phone')}
              {columnSelect('familyCode', 'Family code')}
              {mapping.familyCode === null ? (
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={groupByPhone}
                    onChange={(e) => setGroupByPhone(e.target.checked)}
                    className="size-5 accent-fw-green-700"
                  />
                  <span>Children who share a parent’s phone are brothers and sisters</span>
                </label>
              ) : null}
            </div>
          </Card>
          <Card>
            <SectionTitle>Money</SectionTitle>
            <div className="flex flex-col gap-3">
              {columnSelect('openingBalance', 'Arrears from last term')}
              {detail.feeItems.map((item) => (
                <label key={item.id} className="flex flex-col gap-1">
                  <span>Takes {item.name} (Yes/No)</span>
                  <select
                    value={itemColumn(item.id) ?? ''}
                    onChange={(e) =>
                      setItemColumn(item.id, e.target.value === '' ? null : Number(e.target.value))
                    }
                    className={select}
                  >
                    <option value="">Not in this list</option>
                    {detail.columns.map((c) => (
                      <option key={c.index} value={c.index}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {preview.isPending ? (
            <Loading what="the preview" />
          ) : preview.error ? (
            <ErrorMessage error={preview.error} />
          ) : (
            <Preview preview={preview.data} classes={detail.classes} />
          )}
          <Card>
            <label className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="size-5 accent-fw-green-700"
              />
              <span>Remember these columns for the next list with this layout</span>
            </label>
            <button
              type="button"
              disabled={!preview.data || preview.data.studentCount === 0 || confirm.isPending}
              onClick={() => confirm.mutate({ mapping, groupByPhone, remember })}
              className="mt-3 min-h-11 w-full rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-50"
            >
              {confirm.isPending
                ? 'Starting the import…'
                : preview.data
                  ? `Import ${preview.data.studentCount} ${preview.data.studentCount === 1 ? 'student' : 'students'}`
                  : 'Import'}
            </button>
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

function Preview({
  preview: p,
  classes,
}: {
  preview: RosterPreview;
  classes: RosterImportDetail['classes'];
}) {
  return (
    <>
      <Card>
        <p className="text-lg font-semibold">
          {p.studentCount} {p.studentCount === 1 ? 'student' : 'students'} in {p.familyCount}{' '}
          {p.familyCount === 1 ? 'family' : 'families'}
        </p>
        <ul className="mt-2 flex flex-col gap-1 text-fw-ink">
          {p.existingStudents > 0 ? (
            <li>
              {p.newStudents} new, {p.existingStudents} already in Feewise (they’ll be updated, not
              added twice).
            </li>
          ) : null}
          <li>
            {p.siblingFamilies} {p.siblingFamilies === 1 ? 'family has' : 'families have'} more than
            one child here
            {p.siblingsBy === 'FAMILY_CODE'
              ? ', by family code.'
              : ', found by a shared parent’s phone.'}
          </li>
          {p.badPhones > 0 ? (
            <li>
              {p.badPhones} phone numbers aren’t usable, so those students come in without them.
            </li>
          ) : null}
          {p.skipped.map((s) => (
            <li key={s.reason} className="text-fw-amber-text">
              {rosterSkippedSentence(s)}
            </li>
          ))}
        </ul>
      </Card>
      {p.unknownClasses.length > 0 ? (
        <Card className="border-fw-amber/40 bg-fw-amber-bg">
          <p className="font-semibold text-fw-amber-text">
            Some classes don’t match this school’s classes
          </p>
          <p className="mt-1">
            {p.unknownClasses.map((u) => `“${u.text}” (${u.rows})`).join(', ')}. This school’s
            classes are {classes.map((c) => c.name).join(', ')}. Fix the class names in the list and
            upload it again, or those students are left out.
          </p>
        </Card>
      ) : null}
      <Card className="p-0">
        <p className="px-5 pt-4 text-fw-muted">
          The first {p.rows.length} rows, as Feewise reads them
        </p>
        <ul className="divide-y divide-fw-line">
          {p.rows.map((r) => (
            <li key={r.rowNumber} className="px-5 py-3">
              <Row label={`Row ${r.rowNumber}`}>
                {r.problem ? (
                  <span className="text-fw-amber-text">
                    Left out: {ROSTER_SKIP_TEXT[r.problem]}
                    {r.className ? ` (${r.className})` : ''}
                  </span>
                ) : (
                  <>
                    <span className="font-semibold">
                      {[r.firstName, r.middleName, r.lastName].filter(Boolean).join(' ')}
                    </span>
                    <span className="text-fw-muted"> · {r.className}</span>
                    {r.guardians.length > 0 ? (
                      <span className="block text-sm text-fw-muted">
                        {r.guardians
                          .map((g) => [g.name, g.phoneMasked].filter(Boolean).join(', '))
                          .join(' · ')}
                      </span>
                    ) : null}
                    {r.openingBalanceKobo > 0 || r.feeItems.length > 0 ? (
                      <span className="block text-sm text-fw-muted">
                        {[
                          r.openingBalanceKobo > 0
                            ? `Arrears ${formatNaira(r.openingBalanceKobo)}`
                            : null,
                          ...r.feeItems,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    ) : null}
                  </>
                )}
              </Row>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="w-16 shrink-0 text-sm text-fw-muted">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}
