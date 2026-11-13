import { formatDateRange, formatPercent, ratioBps, toKobo, type Kobo } from '@feewise/shared';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle } from '../components/ui';
import { useAbilities, useOverview } from '../lib/api';

export function HomePage() {
  const { slug = '' } = useParams();
  const { data, error, isPending } = useOverview(slug);
  const { can } = useAbilities(slug);

  if (isPending) return <Loading what="the school" />;
  if (error) return <ErrorMessage error={error} />;

  const { term } = data;
  return (
    <>
      <PageTitle
        title={data.school.name}
        subtitle={
          term
            ? `${term.label} · ${formatDateRange(term.startsOn, term.endsOn)}`
            : 'No term has been set up yet.'
        }
      />

      {can.decideOperators && data.operatorRequests > 0 ? (
        <Link
          to="people"
          className="mb-6 block rounded-2xl border border-fw-amber/40 bg-fw-amber-bg p-5 hover:border-fw-amber"
        >
          <p className="font-semibold text-fw-amber-text">
            {data.operatorRequests === 1
              ? 'A Feewise operator is'
              : `${data.operatorRequests} Feewise operators are`}{' '}
            asking for access to your school
          </p>
          <p className="mt-1">Approve it for 7 or 30 days, or decline it, on the People page.</p>
        </Link>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Stat label="Fees expected this term" value={<Money kobo={data.expectedKobo} compact />}>
          <Money kobo={data.expectedKobo} /> across all students, including arrears and after
          discounts.
        </Stat>
        <Stat label="Students" value={data.studentCount.toLocaleString('en-NG')}>
          In {data.classCount} classes.
        </Stat>
        <Stat label="Families" value={data.familyCount.toLocaleString('en-NG')}>
          {data.siblingFamilyCount} families have more than one child here.
        </Stat>
        <Stat label="Carried over from last term" value={<Money kobo={data.arrearsKobo} compact />}>
          {data.withArrearsCount} {data.withArrearsCount === 1 ? 'student owes' : 'students owe'}{' '}
          money from last term. {data.withDiscountCount}{' '}
          {data.withDiscountCount === 1 ? 'student has' : 'students have'} a scholarship or
          discount.
        </Stat>
      </div>

      {data.collectedKobo === 0 && data.toConfirmCount === 0 ? (
        <Card className="mt-6 border-fw-amber/40 bg-fw-amber-bg">
          <p className="font-semibold text-fw-amber-text">No payments yet</p>
          <p className="mt-1">
            Once a bank statement has been uploaded, you’ll see here how much has been collected and
            who still owes.
          </p>
        </Card>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Stat label="Collected and matched" value={<Money kobo={data.collectedKobo} compact />}>
            {percentOf(data.collectedKobo, data.expectedKobo)} of this term’s fees.{' '}
            <Money kobo={toKobo(Math.max(0, data.expectedKobo - data.collectedKobo))} /> still owed.
          </Stat>
          {data.toConfirmCount > 0 ? (
            <Link
              to="confirm"
              className="block rounded-2xl border border-fw-amber/40 bg-fw-amber-bg p-5 hover:border-fw-amber"
            >
              <p className="text-fw-amber-text">Transfers to confirm</p>
              <p className="mt-1 font-display text-4xl font-semibold text-fw-ink">
                {data.toConfirmCount}
              </p>
              <p className="mt-2 text-fw-ink">
                Confirm{' '}
                {data.toConfirmCount === 1
                  ? 'this transfer'
                  : `these ${data.toConfirmCount} transfers`}{' '}
                so they count towards the right children.
              </p>
            </Link>
          ) : (
            <Stat label="Transfers to confirm" value="0">
              Every payment so far is matched.
            </Stat>
          )}
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Link
          className="flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900"
          to="students"
        >
          Find a student
        </Link>
        <Link
          className="flex min-h-11 items-center justify-center rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 hover:bg-fw-cream"
          to="statements"
        >
          Upload a statement
        </Link>
        <Link
          className="flex min-h-11 items-center justify-center rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 hover:bg-fw-cream"
          to="fees"
        >
          See fees by class
        </Link>
      </div>
    </>
  );
}

const percentOf = (part: Kobo, whole: Kobo) => formatPercent(ratioBps(part, whole));

function Stat({
  label,
  value,
  children,
}: {
  label: string;
  value: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <p className="text-fw-muted">{label}</p>
      <p className="mt-1 font-display text-4xl font-semibold text-fw-ink">{value}</p>
      <p className="mt-2 text-fw-muted">{children}</p>
    </Card>
  );
}
