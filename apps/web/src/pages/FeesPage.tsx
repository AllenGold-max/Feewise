import { sumKobo } from '@feewise/shared';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle, SectionTitle } from '../components/ui';
import { useAbilities, useFeeSchedule } from '../lib/api';
import { classRange } from '../lib/labels';

export function FeesPage() {
  const { slug = '' } = useParams();
  const { can } = useAbilities(slug);
  const { data, error, isPending } = useFeeSchedule(slug);

  if (isPending) return <Loading what="fees" />;
  if (error) return <ErrorMessage error={error} />;
  if (!data.term) return <PageTitle title="Fees" subtitle="No term has been set up yet." />;

  const totalStudents = data.classes.reduce((n, c) => n + c.studentCount, 0);
  const totalExpected = sumKobo(data.classes.map((c) => c.expectedKobo));
  const classNames = data.classes.map((c) => c.name);

  return (
    <>
      <PageTitle title="Fees" subtitle={`What each class pays for ${data.term.label}.`} />
      {can.setup ? (
        <Link
          to="../setup"
          relative="path"
          className="-mt-3 mb-5 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
        >
          Change classes, fees or extras in School setup
        </Link>
      ) : null}

      <SectionTitle>Fees by class</SectionTitle>
      {/* Phones: one card per class */}
      <ul className="flex flex-col gap-3 sm:hidden">
        {data.classes.map((c) => (
          <li key={c.id}>
            <Card>
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-semibold">{c.name}</p>
                <Money kobo={c.feeKobo} className="text-lg font-semibold" />
              </div>
              <p className="mt-1 flex justify-between text-fw-muted">
                <span>{c.studentCount} students</span>
                <span>
                  <Money kobo={c.expectedKobo} /> expected
                </span>
              </p>
            </Card>
          </li>
        ))}
      </ul>

      {/* Wider screens: a table */}
      <Card className="hidden overflow-x-auto p-0 sm:block">
        <table className="w-full text-left">
          <thead className="border-b border-fw-line text-fw-muted">
            <tr>
              <th className="px-5 py-3 font-medium">Class</th>
              <th className="px-5 py-3 text-right font-medium">Students</th>
              <th className="px-5 py-3 text-right font-medium">Fee per child</th>
              <th className="px-5 py-3 text-right font-medium">Expected this term</th>
            </tr>
          </thead>
          <tbody>
            {data.classes.map((c) => (
              <tr key={c.id} className="border-b border-fw-line last:border-0">
                <td className="px-5 py-3 font-medium">{c.name}</td>
                <td className="money px-5 py-3 text-right">{c.studentCount}</td>
                <td className="px-5 py-3 text-right">
                  <Money kobo={c.feeKobo} />
                </td>
                <td className="px-5 py-3 text-right">
                  <Money kobo={c.expectedKobo} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-fw-line font-semibold">
            <tr>
              <td className="px-5 py-3">All classes</td>
              <td className="money px-5 py-3 text-right">{totalStudents}</td>
              <td />
              <td className="px-5 py-3 text-right">
                <Money kobo={totalExpected} />
              </td>
            </tr>
          </tfoot>
        </table>
      </Card>
      <p className="mt-3 text-fw-muted">
        “Expected” includes extras like the school bus, money carried over from last term, and any
        scholarships or discounts.
      </p>

      <div className="mt-8">
        <SectionTitle>Extras parents can choose</SectionTitle>
        {data.feeItems.length === 0 ? (
          <p className="text-fw-muted">This school doesn’t charge for any extras this term.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {data.feeItems.map((item) => (
              <Card key={item.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-semibold">{item.name}</p>
                  <Money kobo={item.amountKobo} className="text-lg font-semibold" />
                </div>
                <p className="mt-1 text-fw-muted">
                  {item.studentCount} {item.studentCount === 1 ? 'student takes' : 'students take'}{' '}
                  this · {classRange(item.classNames, classNames)}
                </p>
              </Card>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
