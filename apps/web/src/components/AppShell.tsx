import type { ReactElement } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { useAbilities, useLogout, useOverview } from '../lib/api';
import { ROLE_WORD, type Abilities } from '../lib/permissions';

type NavItem = {
  to: string;
  label: string;
  icon: () => ReactElement;
  end: boolean;
  badge?: boolean;
  phone: boolean;
  show?: (can: Abilities) => boolean;
};

// Phones get the four places a bursar goes daily (PLAN.md §10), and a menu for the rest; the sidebar has everything.
const NAV: NavItem[] = [
  { to: '', label: 'Home', icon: HomeIcon, end: true, phone: true },
  { to: 'confirm', label: 'To confirm', icon: CheckIcon, end: false, badge: true, phone: true },
  { to: 'payments', label: 'Payments', icon: PaymentsIcon, end: false, phone: false },
  { to: 'who-owes', label: 'Who owes', icon: OwesIcon, end: false, phone: true },
  { to: 'reports', label: 'Reports', icon: ChartIcon, end: false, phone: true },
  { to: 'students', label: 'Students', icon: PeopleIcon, end: false, phone: false },
  { to: 'fees', label: 'Fees', icon: TagIcon, end: false, phone: false },
  {
    to: 'setup',
    label: 'School setup',
    icon: CalendarIcon,
    end: false,
    phone: false,
    show: (can) => can.setup,
  },
  { to: 'statements', label: 'Statements', icon: DocumentIcon, end: false, phone: false },
  {
    to: 'people',
    label: 'People',
    icon: KeyIcon,
    end: false,
    phone: false,
    show: (can) => can.managePeople,
  },
  {
    to: 'audit',
    label: 'Audit log',
    icon: ListIcon,
    end: false,
    phone: false,
    show: (can) => can.viewAudit,
  },
  {
    to: 'settings',
    label: 'Settings',
    icon: GearIcon,
    end: false,
    phone: false,
    show: (can) => can.requestDelete || can.confirmDelete,
  },
];

const navFor = (can: Abilities) => NAV.filter((item) => !item.show || item.show(can));

export function AppShell() {
  const { slug = '' } = useParams();
  const overview = useOverview(slug);
  const { role, can, me } = useAbilities(slug);
  const schoolName = overview.data?.school.name ?? 'Feewise';
  const termLabel = overview.data?.term?.label;
  const toConfirm = overview.data?.toConfirmCount ?? 0;
  const nav = navFor(can);

  const badge = (item: NavItem, placement: 'side' | 'tab') =>
    item.badge && toConfirm > 0 ? (
      <span
        className={`rounded-full bg-fw-amber-bg px-2 text-sm font-semibold text-fw-amber-text ${placement === 'tab' ? 'absolute -top-1 left-1/2 ml-2' : 'ml-auto'}`}
        aria-label={`${toConfirm} to confirm`}
      >
        {toConfirm}
      </span>
    ) : null;

  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden w-60 shrink-0 border-r border-fw-line bg-fw-surface md:block">
        <div className="sticky top-0 flex min-h-dvh flex-col p-5">
          <p className="font-display text-2xl font-semibold text-fw-green-700">Feewise</p>
          <p className="mt-4 font-semibold leading-snug">{schoolName}</p>
          {termLabel ? <p className="text-sm text-fw-muted">{termLabel}</p> : null}
          {me && (me.schools.length > 1 || me.platformRole === 'OPERATOR') ? (
            <Link
              to="/"
              className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-fw-green-700"
            >
              All schools
            </Link>
          ) : null}
          <nav aria-label="Main" className="mt-6 flex flex-col gap-1">
            {nav.map((item) => (
              <NavLink
                key={item.label}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium ${isActive ? 'bg-fw-ok-bg text-fw-green-900' : 'text-fw-ink hover:bg-fw-cream'}`
                }
              >
                <item.icon />
                {item.label}
                {badge(item, 'side')}
              </NavLink>
            ))}
          </nav>
          <div className="mt-auto border-t border-fw-line pt-4">
            <SignedInAs name={me?.user.name} role={role ? ROLE_WORD[role] : null} />
          </div>
        </div>
      </aside>

      <div className="flex-1">
        <header className="flex items-center justify-between gap-3 border-b border-fw-line bg-fw-surface px-4 py-3 md:hidden">
          <span className="min-w-0">
            <span className="block font-display text-xl font-semibold text-fw-green-700">
              Feewise
            </span>
            <span className="block truncate text-sm text-fw-muted">{schoolName}</span>
          </span>
          <Link
            to="menu"
            className="flex min-h-11 shrink-0 items-center rounded-xl border border-fw-line px-4 font-semibold text-fw-green-700"
          >
            Menu
          </Link>
        </header>
        <main className="mx-auto max-w-5xl px-4 pt-6 pb-28 md:px-8 md:pt-10 md:pb-12">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t border-fw-line bg-fw-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {nav
          .filter((item) => item.phone)
          .map((item) => (
            <NavLink
              key={item.label}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-sm ${isActive ? 'font-semibold text-fw-green-700' : 'text-fw-muted'}`
              }
            >
              <item.icon />
              {item.label}
              {badge(item, 'tab')}
            </NavLink>
          ))}
      </nav>
    </div>
  );
}

/** Phones: everything that isn't a tab, plus who's signed in. */
export function MenuPage() {
  const { slug = '' } = useParams();
  const { role, can, me } = useAbilities(slug);
  return (
    <>
      <h1 className="mb-6 font-display text-3xl font-semibold text-fw-green-900">Menu</h1>
      <nav aria-label="More" className="flex flex-col gap-2">
        {navFor(can)
          .filter((item) => !item.phone)
          .map((item) => (
            <Link
              key={item.label}
              to={`../${item.to}`}
              relative="path"
              className="flex min-h-12 items-center gap-3 rounded-2xl border border-fw-line bg-fw-surface px-4 font-medium"
            >
              <item.icon />
              {item.label}
            </Link>
          ))}
        {me?.platformRole === 'OPERATOR' ? (
          <Link
            to="/new-school"
            className="flex min-h-12 items-center rounded-2xl border border-fw-line bg-fw-surface px-4 font-medium"
          >
            Set up a new school
          </Link>
        ) : null}
        <Link
          to="/account"
          className="flex min-h-12 items-center rounded-2xl border border-fw-line bg-fw-surface px-4 font-medium"
        >
          Change password
        </Link>
        {me && (me.schools.length > 1 || me.platformRole === 'OPERATOR') ? (
          <Link
            to="/"
            className="flex min-h-12 items-center rounded-2xl border border-fw-line bg-fw-surface px-4 font-medium"
          >
            Switch school
          </Link>
        ) : null}
      </nav>
      <div className="mt-8">
        <SignedInAs name={me?.user.name} role={role ? ROLE_WORD[role] : null} />
      </div>
    </>
  );
}

function SignedInAs({ name, role }: { name: string | undefined; role: string | null }) {
  const navigate = useNavigate();
  const logout = useLogout();
  return (
    <>
      <p className="font-semibold">{name ?? ''}</p>
      {role ? <p className="text-sm text-fw-muted">{role}</p> : null}
      <Link
        to="/account"
        className="mt-2 flex min-h-11 items-center text-sm font-semibold text-fw-green-700"
      >
        Change password
      </Link>
      <button
        type="button"
        disabled={logout.isPending}
        onClick={() =>
          logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) })
        }
        className="mt-2 min-h-11 font-semibold text-fw-green-700"
      >
        {logout.isPending ? 'Signing out…' : 'Sign out'}
      </button>
    </>
  );
}

function HomeIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path
        d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.5 2.5L16 9.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function OwesIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M8 6h12M8 12h12M8 18h12" strokeLinecap="round" />
      <circle cx="4" cy="6" r="1" fill="currentColor" />
      <circle cx="4" cy="12" r="1" fill="currentColor" />
      <circle cx="4" cy="18" r="1" fill="currentColor" />
    </svg>
  );
}

function ChartIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M4 20V4M4 20h16" strokeLinecap="round" />
      <path d="M8 16v-4M12 16V8M16 16v-6" strokeLinecap="round" />
    </svg>
  );
}

function PeopleIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" strokeLinecap="round" />
      <path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.7.8 2.9 2.5 3.5 5.2" strokeLinecap="round" />
    </svg>
  );
}

function DocumentIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path
        d="M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"
        strokeLinejoin="round"
      />
      <path d="M14 3v4h4M8.5 12h7M8.5 16h7" strokeLinecap="round" />
    </svg>
  );
}

function PaymentsIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 9h18M7 15h4" strokeLinecap="round" />
    </svg>
  );
}

function TagIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" strokeLinejoin="round" />
      <circle cx="7.5" cy="7.5" r="1.5" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" strokeLinecap="round" />
    </svg>
  );
}

function KeyIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 9-9M17 6l3 3M14 9l2 2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ListIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" strokeLinecap="round" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="12" cy="12" r="3" />
      <path
        d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}
