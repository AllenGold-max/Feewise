import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Link, Navigate, RouterProvider } from 'react-router';
import { AppShell, MenuPage } from './components/AppShell';
import { Card, ErrorMessage, Loading, PageTitle } from './components/ui';
import type { MeSchool } from '@feewise/shared';
import { ApiError, useMe, useRequestAccess, useSchools } from './lib/api';
import { AccountPage } from './pages/AccountPage';
import { AuditPage } from './pages/AuditPage';
import { FeesPage } from './pages/FeesPage';
import { HomePage } from './pages/HomePage';
import { InvitePage } from './pages/InvitePage';
import { LoginPage } from './pages/LoginPage';
import { NewSchoolPage } from './pages/NewSchoolPage';
import { NextTermPage } from './pages/NextTermPage';
import { PaymentPage } from './pages/PaymentPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { PeoplePage } from './pages/PeoplePage';
import { RemindersPage } from './pages/RemindersPage';
import { ReportPage } from './pages/ReportPage';
import { ReportsPage } from './pages/ReportsPage';
import { ReviewPage } from './pages/ReviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { SetupPage } from './pages/SetupPage';
import { StatementImportPage } from './pages/StatementImportPage';
import { StatementsPage } from './pages/StatementsPage';
import { StudentImportMapPage } from './pages/StudentImportMapPage';
import { StudentImportPage } from './pages/StudentImportPage';
import { StudentPage } from './pages/StudentPage';
import { StudentsPage } from './pages/StudentsPage';
import { WhoOwesPage } from './pages/WhoOwesPage';

/** A 401 anywhere means the session has ended: go to sign-in and come back here afterwards. */
function toSignIn(error: unknown): void {
  const path = window.location.pathname;
  if (
    !(error instanceof ApiError) ||
    error.status !== 401 ||
    path === '/login' ||
    path.startsWith('/invite/')
  )
    return;
  window.location.assign(`/login?next=${encodeURIComponent(path + window.location.search)}`);
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: toSignIn }),
  mutationCache: new MutationCache({ onError: toSignIn }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 1,
    },
  },
});

const router = createBrowserRouter([
  { path: '/', element: <SchoolPicker /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/invite/:token', element: <InvitePage /> },
  { path: '/new-school', element: <NewSchoolPage /> },
  { path: '/account', element: <AccountPage /> },
  {
    path: '/s/:slug',
    element: <AppShell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'fees', element: <FeesPage /> },
      { path: 'students', element: <StudentsPage /> },
      { path: 'students/import', element: <StudentImportPage /> },
      { path: 'students/import/:importId', element: <StudentImportMapPage /> },
      { path: 'students/:studentId', element: <StudentPage /> },
      { path: 'statements', element: <StatementsPage /> },
      { path: 'statements/:importId', element: <StatementImportPage /> },
      { path: 'payments', element: <PaymentsPage /> },
      { path: 'payments/:transferId', element: <PaymentPage /> },
      { path: 'confirm', element: <ReviewPage /> },
      { path: 'who-owes', element: <WhoOwesPage /> },
      { path: 'reminders', element: <RemindersPage /> },
      { path: 'reports', element: <ReportsPage /> },
      { path: 'reports/:reportId', element: <ReportPage /> },
      { path: 'people', element: <PeoplePage /> },
      { path: 'audit', element: <AuditPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'setup', element: <SetupPage /> },
      { path: 'setup/next-term', element: <NextTermPage /> },
      { path: 'menu', element: <MenuPage /> },
    ],
  },
  { path: '*', element: <NotFound /> },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

function SchoolPicker() {
  const { data, error, isPending } = useSchools();
  const me = useMe();
  if (me.data?.platformRole === 'OPERATOR') return <OperatorSchools schools={me.data.schools} />;
  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <p className="mb-8 font-display text-3xl font-semibold text-fw-green-700">Feewise</p>
      {isPending || me.isPending ? (
        <Loading what="schools" />
      ) : error ? (
        <ErrorMessage error={error} />
      ) : data.length === 1 ? (
        <Navigate to={`/s/${data[0]!.slug}`} replace />
      ) : (
        <>
          <PageTitle
            title={data.length === 0 ? 'You don’t have a school yet' : 'Choose a school'}
          />
          {data.length === 0 ? (
            <Card>
              <p className="text-fw-muted">Ask your school’s proprietor for an invite link.</p>
            </Card>
          ) : null}
          <ul className="flex flex-col gap-3">
            {data.map((s) => (
              <li key={s.slug}>
                <Link
                  to={`/s/${s.slug}`}
                  className="flex min-h-11 items-center rounded-2xl border border-fw-line bg-fw-surface p-4 font-semibold hover:border-fw-green-700"
                >
                  {s.name}
                </Link>
              </li>
            ))}
          </ul>
          <Link
            to="/account"
            className="mt-4 flex min-h-11 items-center font-semibold text-fw-green-700"
          >
            Change your password
          </Link>
        </>
      )}
    </main>
  );
}

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Lagos',
  });

/** Operators see every school they're assigned to, and whether the school has let them in (PLAN.md §9). */
function OperatorSchools({ schools }: { schools: MeSchool[] }) {
  const ask = useRequestAccess();
  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <p className="mb-8 font-display text-3xl font-semibold text-fw-green-700">Feewise</p>
      <PageTitle
        title={schools.length === 0 ? 'No schools yet' : 'Your schools'}
        subtitle="Each school’s proprietor decides when you can open it, and for how long."
      />
      <ul className="flex flex-col gap-3">
        {schools.map((s) => {
          const access = s.access ?? { status: 'ACTIVE' as const, until: null };
          return (
            <li key={s.slug}>
              {access.status === 'ACTIVE' ? (
                <Link
                  to={`/s/${s.slug}`}
                  className="block rounded-2xl border border-fw-line bg-fw-surface p-4 hover:border-fw-green-700"
                >
                  <p className="font-semibold">{s.name}</p>
                  {access.until ? (
                    <p className="text-sm text-fw-muted">
                      You can open it until {longDate(access.until)}.
                    </p>
                  ) : null}
                </Link>
              ) : (
                <Card className="p-4">
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-fw-muted">
                    {access.status === 'PENDING'
                      ? 'Waiting for the proprietor to approve your access.'
                      : access.status === 'EXPIRED'
                        ? `Your access ended${access.until ? ` on ${longDate(access.until)}` : ''}.`
                        : access.status === 'DECLINED'
                          ? 'The proprietor declined your last request.'
                          : 'The proprietor removed your access.'}
                  </p>
                  {access.status !== 'PENDING' ? (
                    <button
                      type="button"
                      disabled={ask.isPending}
                      onClick={() => ask.mutate(s.slug)}
                      className="mt-3 min-h-11 rounded-xl border border-fw-line bg-fw-surface px-4 font-semibold text-fw-green-700 disabled:opacity-60"
                    >
                      Ask for access
                    </button>
                  ) : null}
                </Card>
              )}
            </li>
          );
        })}
      </ul>
      {ask.error ? (
        <div className="mt-3">
          <ErrorMessage error={ask.error} />
        </div>
      ) : null}
      <Link
        to="/new-school"
        className="mt-6 flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 sm:inline-flex"
      >
        Set up a new school
      </Link>
      <Link
        to="/account"
        className="mt-4 flex min-h-11 items-center font-semibold text-fw-green-700"
      >
        Change your password
      </Link>
    </main>
  );
}

function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <PageTitle title="We couldn’t find that page" />
      <Link to="/" className="font-semibold text-fw-green-700">
        Go to the start
      </Link>
    </main>
  );
}
