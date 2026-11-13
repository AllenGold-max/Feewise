import { formatLongDate, sumKobo, type DebtorRow } from '@feewise/shared';
import { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle } from '../components/ui';
import { useAbilities, useDebtors } from '../lib/api';

export function WhoOwesPage() {
  const { slug = '' } = useParams();
  const { can } = useAbilities(slug);
  const [params, setParams] = useSearchParams();
  const className = params.get('class') ?? '';
  const { data, error, isPending } = useDebtors(slug);

  const classes = useMemo(() => {
    const byOrder = new Map<string, number>();
    for (const d of data?.items ?? []) byOrder.set(d.className, d.classSortOrder);
    return [...byOrder.entries()].sort((a, b) => a[1] - b[1]).map(([name]) => name);
  }, [data]);

  if (isPending) return <Loading what="who still owes" />;
  if (error) return <ErrorMessage error={error} />;

  const items = className ? data.items.filter((d) => d.className === className) : data.items;
  const owed = sumKobo(items.map((d) => d.balanceKobo));

  return (
    <>
      <PageTitle
        title="Who still owes"
        subtitle={
          data.items.length === 0 ? (
            'Every student has paid in full.'
          ) : (
            <>
              {items.length === 1
                ? '1 student still owes'
                : `${items.length.toLocaleString('en-NG')} students still owe`}{' '}
              <Money kobo={owed} />
              {className ? ` in ${className}` : ''}. Largest balance first, as of{' '}
              {formatLongDate(data.asOf)}.
            </>
          )
        }
      />

      {data.items.length > 0 ? (
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <label className="flex flex-col gap-1 sm:w-64">
            <span className="text-fw-muted">Class</span>
            <select
              value={className}
              onChange={(e) =>
                setParams(e.target.value ? { class: e.target.value } : {}, { replace: true })
              }
              className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
            >
              <option value="">All classes</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          {can.fullPhones ? (
            <Link
              to="../reminders"
              relative="path"
              className="flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900"
            >
              Send reminders
            </Link>
          ) : null}
        </div>
      ) : null}

      {items.length === 0 ? null : (
        <>
          {/* Phones: cards. */}
          <ul className="flex flex-col gap-3 sm:hidden">
            {items.map((d) => (
              <li key={d.studentId}>
                <Link
                  to={`../students/${d.studentId}`}
                  relative="path"
                  className="block rounded-2xl border border-fw-line bg-fw-surface p-4 hover:border-fw-green-700"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{d.name}</p>
                      <p className="text-fw-muted">{d.className}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <Money kobo={d.balanceKobo} className="font-semibold text-fw-clay" />
                      <p className="text-sm text-fw-muted">still owes</p>
                    </div>
                  </div>
                  <p className="mt-2 text-fw-muted">
                    {d.paidKobo > 0 ? (
                      <>
                        Paid <Money kobo={d.paidKobo} />
                        {d.lastPaymentOn ? `, last on ${formatLongDate(d.lastPaymentOn)}` : ''}
                      </>
                    ) : (
                      'Nothing paid yet'
                    )}
                    {d.phoneMasked ? ` · ${d.phoneMasked}` : ''}
                  </p>
                  {d.note ? <p className="mt-1 text-sm text-fw-amber-text">{d.note}</p> : null}
                </Link>
              </li>
            ))}
          </ul>

          {/* Wider screens: a table. */}
          <Card className="hidden overflow-x-auto p-0 sm:block">
            <table className="w-full text-left">
              <thead className="border-b border-fw-line text-fw-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Student</th>
                  <th className="px-4 py-3 font-medium">Class</th>
                  <th className="px-4 py-3 text-right font-medium">Paid</th>
                  <th className="px-4 py-3 text-right font-medium">Balance</th>
                  <th className="px-4 py-3 font-medium">Last payment</th>
                  <th className="px-4 py-3 font-medium">Parent’s phone</th>
                </tr>
              </thead>
              <tbody>
                {items.map((d) => (
                  <Row key={d.studentId} d={d} />
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </>
  );
}

function Row({ d }: { d: DebtorRow }) {
  return (
    <tr className="border-b border-fw-line last:border-0">
      <td className="px-4 py-3">
        <Link
          to={`../students/${d.studentId}`}
          relative="path"
          className="font-semibold text-fw-green-700 hover:underline"
        >
          {d.name}
        </Link>
        {d.note ? <p className="text-sm text-fw-amber-text">{d.note}</p> : null}
      </td>
      <td className="px-4 py-3">{d.className}</td>
      <td className="px-4 py-3 text-right">
        <Money kobo={d.paidKobo} />
      </td>
      <td className="px-4 py-3 text-right">
        <Money kobo={d.balanceKobo} className="font-semibold text-fw-clay" />
      </td>
      <td className="px-4 py-3 whitespace-nowrap">
        {d.lastPaymentOn ? formatLongDate(d.lastPaymentOn) : '—'}
      </td>
      <td className="px-4 py-3 whitespace-nowrap">{d.phoneMasked ?? '—'}</td>
    </tr>
  );
}
