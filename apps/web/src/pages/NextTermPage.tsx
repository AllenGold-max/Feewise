import {
  asLocalDate,
  formatNaira,
  type NextTermInput,
  type NextTermPreview,
  type SchoolSetup,
} from '@feewise/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle, SectionTitle } from '../components/ui';
import { useAbilities, usePreviewNextTerm, useSchoolSetup, useStartNextTerm } from '../lib/api';

const input = 'min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3';

export function NextTermPage() {
  const { slug = '' } = useParams();
  const { can } = useAbilities(slug);
  const setup = useSchoolSetup(slug);
  if (!can.setup) return <Card>The proprietor and your Feewise operator start the next term.</Card>;
  if (setup.isPending) return <Loading what="the school’s setup" />;
  if (setup.error) return <ErrorMessage error={setup.error} />;
  if (!setup.data.next) return <Card>There’s no open term.</Card>;
  return <Wizard slug={slug} setup={setup.data} />;
}

function Wizard({ slug, setup }: { slug: string; setup: SchoolSetup }) {
  const navigate = useNavigate();
  const next = setup.next!;
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [promotions, setPromotions] = useState(next.promotions);
  const [carryAnyway, setCarryAnyway] = useState(false);
  const preview = usePreviewNextTerm(slug);
  const start = useStartNextTerm(slug);
  const ready = startsOn !== '' && endsOn !== '' && endsOn > startsOn;
  const body = useMemo<NextTermInput | null>(
    () =>
      ready
        ? { startsOn: asLocalDate(startsOn), endsOn: asLocalDate(endsOn), promotions, carryAnyway }
        : null,
    [ready, startsOn, endsOn, promotions, carryAnyway],
  );

  // The preview follows every change, so what's shown is what will happen.
  const { mutate: refresh } = preview;
  useEffect(() => {
    if (body) refresh(body);
  }, [body, refresh]);

  const className = (id: string) => setup.classes.find((c) => c.id === id)?.name ?? '';

  return (
    <>
      <Link
        to=".."
        relative="path"
        className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
      >
        ← School setup
      </Link>
      <PageTitle
        title={`Start ${next.label}`}
        subtitle="Check the dates and what happens to each class. Nothing changes until you press Start."
      />

      <Card className="mb-6">
        <SectionTitle>Dates</SectionTitle>
        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="flex flex-col gap-1">
            <span>Starts</span>
            <input
              type="date"
              required
              value={startsOn}
              onChange={(e) => setStartsOn(e.target.value)}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span>Ends</span>
            <input
              type="date"
              required
              value={endsOn}
              onChange={(e) => setEndsOn(e.target.value)}
              className={input}
            />
          </label>
        </div>
      </Card>

      {next.newSession ? (
        <Card className="mb-6">
          <SectionTitle>Where each class goes</SectionTitle>
          <p className="mb-3 text-fw-muted">
            A new session: each class moves up. Change any that are different, such as a class that
            repeats.
          </p>
          <ul className="flex flex-col gap-2">
            {promotions.map((p) => (
              <li key={p.fromClassId} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <span className="font-semibold">{className(p.fromClassId)}</span>
                <span aria-hidden="true">→</span>
                <select
                  aria-label={`Next class for ${className(p.fromClassId)}`}
                  value={p.toClassId ?? ''}
                  onChange={(e) =>
                    setPromotions((all) =>
                      all.map((x) =>
                        x.fromClassId === p.fromClassId
                          ? { ...x, toClassId: e.target.value || null }
                          : x,
                      ),
                    )
                  }
                  className={input}
                >
                  <option value="">Leaves the school</option>
                  {setup.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {preview.data ? <Summary p={preview.data} /> : ready ? <Loading what="the summary" /> : null}
      {preview.error ? <ErrorMessage error={preview.error} /> : null}

      {setup.toConfirmCount > 0 ? (
        <Card className="mb-6 border-fw-amber/40 bg-fw-amber-bg">
          <p className="font-semibold text-fw-amber-text">
            {setup.toConfirmCount} {setup.toConfirmCount === 1 ? 'transfer is' : 'transfers are'}{' '}
            still waiting to be confirmed
          </p>
          <p className="mt-1">
            Their money isn’t counted yet, so some balances carried forward may be too high.{' '}
            <Link
              to="../../confirm"
              relative="path"
              className="font-semibold text-fw-green-700 underline"
            >
              Confirm them first
            </Link>
            , or carry the balances forward as they are.
          </p>
          <label className="mt-3 flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              checked={carryAnyway}
              onChange={(e) => setCarryAnyway(e.target.checked)}
              className="size-5 accent-fw-green-700"
            />
            <span>Carry the balances forward anyway</span>
          </label>
        </Card>
      ) : null}

      {start.error ? (
        <div className="mb-4">
          <ErrorMessage error={start.error} />
        </div>
      ) : null}
      <button
        type="button"
        disabled={
          !body || !preview.data || start.isPending || (setup.toConfirmCount > 0 && !carryAnyway)
        }
        onClick={() => body && start.mutate(body, { onSuccess: () => navigate(`/s/${slug}`) })}
        className="min-h-11 w-full rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-50 sm:w-auto"
      >
        {start.isPending ? 'Starting…' : `Start ${next.label}`}
      </button>
      <p className="mt-2 text-sm text-fw-muted">
        This closes the current term. Its payments and reports stay as they are.
      </p>
    </>
  );
}

function Summary({ p }: { p: NextTermPreview }) {
  return (
    <Card className="mb-6">
      <SectionTitle>What will happen</SectionTitle>
      <ul className="flex flex-col gap-1">
        <li>
          {p.continuing} {p.continuing === 1 ? 'student continues' : 'students continue'}
          {p.newSession ? ', each in their new class' : ' in the same class'}.
        </li>
        {p.leaving > 0 ? <li>{p.leaving} in the top class leave the school.</li> : null}
        {p.notContinuing > 0 ? (
          <li>{p.notContinuing} already marked as left aren’t carried forward.</li>
        ) : null}
        <li>{formatNaira(p.arrearsKobo)} still owed is carried forward as arrears.</li>
        {p.creditKobo > 0 ? (
          <li>{formatNaira(p.creditKobo)} paid in advance is carried forward as credit.</li>
        ) : null}
        <li>
          Fees, extras and scholarships are copied. You can change fees afterwards in School setup.
        </li>
      </ul>
      {p.newSession ? (
        <ul className="mt-3 flex flex-col gap-1 border-t border-fw-line pt-3 text-fw-muted">
          {p.byClass.map((row) => (
            <li key={`${row.fromClass}>${row.toClass}`}>
              {row.fromClass} → {row.toClass ?? 'leaves'}: {row.students}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
