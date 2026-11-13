import { formatLongDate, formatNaira, toKobo, type Kobo } from '@feewise/shared';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle, SectionTitle, Tag } from '../components/ui';
import { useAbilities, useFeeSchedule, useStudent, useStudentChange } from '../lib/api';
import { tagLabel } from '../lib/labels';

export function StudentPage() {
  const { slug = '', studentId = '' } = useParams();
  const { data, error, isPending } = useStudent(slug, studentId);

  const back = (
    <Link
      to=".."
      relative="path"
      className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
    >
      ← All students
    </Link>
  );
  if (isPending) return <Loading what="the student" />;
  if (error)
    return (
      <>
        {back}
        <ErrorMessage error={error} />
      </>
    );

  const { fees } = data;
  const discountTags = fees.tags.filter((t) => t.kind === 'DISCOUNT');
  return (
    <>
      {back}
      <PageTitle
        title={data.fullName}
        subtitle={[data.className, data.externalId].filter(Boolean).join(' · ')}
      />
      {data.status !== 'ACTIVE' ? (
        <div className="-mt-3 mb-6 rounded-xl bg-fw-amber-bg p-3 text-fw-amber-text">
          {data.status === 'GRADUATED' ? 'Finished at this school.' : 'Has left the school.'} They
          won’t be carried into the next term.
        </div>
      ) : null}
      {data.knownAs.length > 0 ? (
        <div className="-mt-3 mb-6">
          <Tag>Known as {data.knownAs.join(', ')}</Tag>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <SectionTitle>Fees for {data.term.label}</SectionTitle>
          <dl className="flex flex-col">
            <Row label={`Class fee (${data.className})`} kobo={fees.classFeeKobo} />
            {fees.feeItems.map((item) => (
              <Row key={item.name} label={item.name} kobo={item.amountKobo} />
            ))}
            {fees.discountKobo > 0 ? (
              <Row
                label={discountTags.map(tagLabel).join(', ') || 'Discount'}
                kobo={toKobo(-fees.discountKobo)}
              />
            ) : null}
            {fees.openingBalanceKobo !== 0 ? (
              <Row
                label={
                  fees.openingBalanceKobo > 0 ? 'Owed from last term' : 'In credit from last term'
                }
                kobo={fees.openingBalanceKobo}
              />
            ) : null}
            <Row label="Expected this term" kobo={fees.expectedKobo} strong />
          </dl>
          <div
            className={`mt-4 rounded-xl p-3 ${data.balanceKobo <= 0 ? 'bg-fw-ok-bg' : 'bg-fw-clay-bg'}`}
          >
            <p className="flex justify-between gap-3 font-semibold">
              <span>
                {data.balanceKobo > 0
                  ? 'Still owes'
                  : data.balanceKobo < 0
                    ? 'In credit'
                    : 'Paid in full'}
              </span>
              {data.balanceKobo !== 0 ? <Money kobo={toKobo(Math.abs(data.balanceKobo))} /> : null}
            </p>
            <p className="text-sm text-fw-muted">
              <Money kobo={data.paidKobo} /> paid so far
            </p>
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <SectionTitle>Payments this term</SectionTitle>
            {data.payments.length === 0 ? (
              <p className="text-fw-muted">No payments matched yet.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-fw-line">
                {data.payments.map((p) => (
                  <li key={p.transferId} className="flex items-start justify-between gap-3 py-2">
                    <div>
                      <Link
                        to={`../../payments/${p.transferId}`}
                        relative="path"
                        className="font-medium text-fw-green-700"
                      >
                        {formatLongDate(p.valueDate)}
                      </Link>
                      <p className="text-sm text-fw-muted">
                        {p.method === 'SIBLING'
                          ? `Part of a ${formatNaira(p.transferAmountKobo)} payment for brothers and sisters`
                          : p.method === 'INSTALMENT'
                            ? 'Part payment'
                            : 'Payment'}
                        {p.confirmedByPerson ? ' · confirmed by the school' : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <Money kobo={p.appliedKobo} className="font-semibold" />
                      <p className="text-sm text-fw-muted">
                        balance <Money kobo={p.balanceAfterKobo} />
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <SectionTitle>Parents and guardians</SectionTitle>
            {data.family.guardians.length === 0 ? (
              <p className="text-fw-muted">No parent or guardian on record.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.family.guardians.map((g) => (
                  <li key={g.fullName}>
                    <span className="font-medium">{g.fullName}</span>
                    {g.relationship ? (
                      <span className="text-fw-muted"> · {g.relationship}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-sm text-fw-muted">Phone numbers are kept private for now.</p>
          </Card>

          <Card>
            <SectionTitle>Brothers and sisters here</SectionTitle>
            {data.siblings.length === 0 ? (
              <p className="text-fw-muted">None at this school.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {data.siblings.map((s) => (
                  <li key={s.id}>
                    <Link
                      to={`../${s.id}`}
                      relative="path"
                      className="inline-flex min-h-11 items-center font-semibold text-fw-green-700"
                    >
                      {s.fullName}
                    </Link>
                    {s.className ? <span className="text-fw-muted"> · {s.className}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      <StudentChanges
        slug={slug}
        studentId={studentId}
        className={data.className}
        status={data.status}
      />
    </>
  );
}

function Row({ label, kobo, strong = false }: { label: ReactNode; kobo: Kobo; strong?: boolean }) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 py-2 ${strong ? 'mt-1 border-t border-fw-line pt-3 font-semibold' : ''}`}
    >
      <dt>{label}</dt>
      <dd>
        <Money kobo={kobo} />
      </dd>
    </div>
  );
}

/** Moving a student between classes this term, or marking that they've left (PLAN.md §11 Phase 9). */
function StudentChanges({
  slug,
  studentId,
  className,
  status,
}: {
  slug: string;
  studentId: string;
  className: string;
  status: 'ACTIVE' | 'WITHDRAWN' | 'GRADUATED';
}) {
  const { can } = useAbilities(slug);
  const fees = useFeeSchedule(slug);
  const change = useStudentChange(slug, studentId);
  const [classId, setClassId] = useState('');
  if (!can.changeStudents) return null;
  const others = (fees.data?.classes ?? []).filter((c) => c.name !== className);
  const button =
    'min-h-11 rounded-xl border border-fw-line bg-fw-surface px-4 font-semibold disabled:opacity-50';
  return (
    <Card className="mt-6">
      <SectionTitle>Changes</SectionTitle>
      {status === 'ACTIVE' ? (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="flex flex-1 flex-col gap-1">
              <span>Move to another class this term</span>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
              >
                <option value="">Choose a class</option>
                {others.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatNaira(c.feeKobo)})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!classId || change.isPending}
              onClick={() =>
                change.mutate({ action: 'move', classId }, { onSuccess: () => setClassId('') })
              }
              className={`${button} text-fw-green-700`}
            >
              Move
            </button>
          </div>
          <p className="mt-1 text-sm text-fw-muted">Their fee changes to the new class’s fee.</p>
          <button
            type="button"
            disabled={change.isPending}
            onClick={() => change.mutate({ action: 'withdraw' })}
            className={`${button} mt-4 text-fw-clay`}
          >
            Mark as left the school
          </button>
          <p className="mt-1 text-sm text-fw-muted">
            They stay on this term’s records, but aren’t carried into the next term.
          </p>
        </>
      ) : (
        <button
          type="button"
          disabled={change.isPending}
          onClick={() => change.mutate({ action: 'reinstate' })}
          className={`${button} text-fw-green-700`}
        >
          They’re back: carry them into the next term again
        </button>
      )}
      {change.error ? (
        <div className="mt-3">
          <ErrorMessage error={change.error} />
        </div>
      ) : null}
    </Card>
  );
}
