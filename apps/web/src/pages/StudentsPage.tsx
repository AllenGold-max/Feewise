import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle, Tag } from '../components/ui';
import { useAbilities, useFeeSchedule, useStudents } from '../lib/api';
import { siblingText, tagLabel } from '../lib/labels';

export function StudentsPage() {
  const { slug = '' } = useParams();
  const { can } = useAbilities(slug);
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const classCode = params.get('class') ?? '';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);

  const [draft, setDraft] = useState(search);
  useEffect(() => setDraft(search), [search]);
  // Search as the bursar types, without a request per keystroke.
  useEffect(() => {
    if (draft === search) return;
    const timer = setTimeout(() => update({ q: draft, page: '' }), 300);
    return () => clearTimeout(timer);
  });

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };

  const classes = useFeeSchedule(slug).data?.classes ?? [];
  const { data, error, isPending, isFetching } = useStudents(slug, { search, classCode, page });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle
        title="Students"
        subtitle={data?.term ? `Everyone enrolled for ${data.term.label}.` : undefined}
      />
      {can.onboard ? (
        <Link
          to="import"
          className="mb-5 flex min-h-11 items-center justify-center rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 hover:bg-fw-cream sm:inline-flex"
        >
          Import the student list
        </Link>
      ) : null}

      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <label className="flex-1">
          <span className="sr-only">Search by name or student ID</span>
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Search by name or student ID"
            className="min-h-11 w-full rounded-xl border border-fw-line bg-fw-surface px-4 focus:outline-2 focus:outline-fw-green-700"
          />
        </label>
        <label>
          <span className="sr-only">Class</span>
          <select
            value={classCode}
            onChange={(e) => update({ class: e.target.value, page: '' })}
            className="min-h-11 w-full rounded-xl border border-fw-line bg-fw-surface px-4 sm:w-48"
          >
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isPending ? (
        <Loading what="students" />
      ) : error ? (
        <ErrorMessage error={error} />
      ) : data.items.length === 0 ? (
        <Card>
          <p>No students match that search.</p>
        </Card>
      ) : (
        <>
          <p className="mb-3 text-fw-muted" aria-live="polite">
            {data.total === 1 ? '1 student' : `${data.total.toLocaleString('en-NG')} students`}
            {isFetching ? ' · updating…' : ''}
          </p>
          <ul className="flex flex-col gap-3">
            {data.items.map((s) => (
              <li key={s.id}>
                <Link
                  to={s.id}
                  className="block rounded-2xl border border-fw-line bg-fw-surface p-4 hover:border-fw-green-700"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-fw-ink">{s.fullName}</p>
                      <p className="text-fw-muted">
                        {s.className}
                        {s.externalId ? ` · ${s.externalId}` : ''}
                        {siblingText(s.siblingCount) ? ` · ${siblingText(s.siblingCount)}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <Money kobo={s.expectedKobo} className="font-semibold" />
                      <p className="text-sm text-fw-muted">expected</p>
                    </div>
                  </div>
                  {s.knownAs.length > 0 || s.tags.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {s.knownAs.length > 0 ? <Tag>Known as {s.knownAs.join(', ')}</Tag> : null}
                      {s.tags.map((t) => (
                        <Tag key={tagLabel(t)}>{tagLabel(t)}</Tag>
                      ))}
                    </div>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>

          {pages > 1 ? (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => update({ page: String(page - 1) })}
                className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-fw-muted">
                Page {page} of {pages}
              </span>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => update({ page: String(page + 1) })}
                className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 disabled:opacity-40"
              >
                Next
              </button>
            </nav>
          ) : null}
        </>
      )}
    </>
  );
}
