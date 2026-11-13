import type { CreatedInvite, Member, OperatorMember, SchoolRole } from '@feewise/shared';
import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle, SectionTitle } from '../components/ui';
import {
  useApproveOperator,
  useEndOperatorAccess,
  useInvitePerson,
  usePeople,
  useRemovePerson,
  useRevokeInvite,
} from '../lib/api';
import { ROLE_WORD } from '../lib/permissions';

export function PeoplePage() {
  const { slug = '' } = useParams();
  const people = usePeople(slug);
  const revoke = useRevokeInvite(slug);
  const remove = useRemovePerson(slug);
  const [confirming, setConfirming] = useState<string | null>(null);

  if (people.isPending) return <Loading what="people" />;
  if (people.error) return <ErrorMessage error={people.error} />;
  const { members, operators, invites, canManage, canDecideOperators } = people.data;

  return (
    <>
      <PageTitle
        title="People"
        subtitle="Who can use Feewise for this school. Proprietors see everything; bursars also upload statements and confirm transfers."
      />

      {canManage ? <InviteForm slug={slug} /> : null}

      <SectionTitle>Members</SectionTitle>
      <ul className="mb-8 flex flex-col gap-3">
        {members.map((m) => (
          <li key={m.userId}>
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {m.name}
                    {m.isYou ? <span className="font-normal text-fw-muted"> (you)</span> : null}
                  </p>
                  <p className="break-all text-fw-muted">
                    {ROLE_WORD[m.role]} · {m.email}
                  </p>
                </div>
                {canManage && canRemove(m) ? (
                  confirming === m.userId ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={remove.isPending}
                        onClick={() =>
                          remove.mutate(m.userId, { onSuccess: () => setConfirming(null) })
                        }
                        className="min-h-11 rounded-xl bg-fw-clay px-4 font-semibold text-white disabled:opacity-60"
                      >
                        {remove.isPending ? 'Removing…' : `Remove ${m.name.split(' ')[0]}`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirming(null)}
                        className="min-h-11 rounded-xl px-4 font-semibold text-fw-muted"
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirming(m.userId)}
                      className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-4 font-semibold text-fw-clay hover:bg-fw-clay-bg"
                    >
                      Remove
                    </button>
                  )
                ) : null}
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {remove.error ? (
        <div className="mb-6">
          <ErrorMessage error={remove.error} />
        </div>
      ) : null}

      {operators.length > 0 ? (
        <Operators slug={slug} operators={operators} canDecide={canDecideOperators} />
      ) : null}

      {invites.length > 0 ? (
        <>
          <SectionTitle>Invites not yet accepted</SectionTitle>
          <ul className="flex flex-col gap-3">
            {invites.map((i) => (
              <li key={i.id}>
                <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="break-all font-semibold">{i.email}</p>
                    <p className="text-fw-muted">
                      {ROLE_WORD[i.role]} · link works until{' '}
                      {new Date(i.expiresAt).toLocaleString('en-NG', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: 'Africa/Lagos',
                      })}
                    </p>
                  </div>
                  {canManage ? (
                    <button
                      type="button"
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(i.id)}
                      className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-4 font-semibold text-fw-ink hover:bg-fw-cream"
                    >
                      Cancel invite
                    </button>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

// Operators are assigned by the Feewise team, and nobody removes themselves.
const canRemove = (m: Member) => m.role !== 'OPERATOR' && !m.isYou;

function InviteForm({ slug }: { slug: string }) {
  const invite = useInvitePerson(slug);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<SchoolRole>('BURSAR');
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setCopied(false);
    invite.mutate({ email, role }, { onSuccess: (result) => (setCreated(result), setEmail('')) });
  };

  return (
    <Card className="mb-8">
      <p className="font-semibold">Invite someone</p>
      <p className="mt-1 text-fw-muted">
        Feewise makes a link for them. Send it on WhatsApp or by email; it works once, for 3 days.
      </p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1">
          <span>Their email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
          />
        </label>
        <label className="flex flex-col gap-1 sm:w-44">
          <span>Role</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as SchoolRole)}
            className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
          >
            <option value="BURSAR">Bursar</option>
            <option value="PROPRIETOR">Proprietor</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={invite.isPending}
          className="min-h-11 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60"
        >
          {invite.isPending ? 'Making the link…' : 'Make an invite link'}
        </button>
      </form>
      {invite.error ? (
        <div className="mt-3">
          <ErrorMessage error={invite.error} />
        </div>
      ) : null}
      {created ? (
        <div className="mt-4 rounded-xl bg-fw-ok-bg p-3">
          <p>
            Here’s the link for {created.email}. Only send it to them: anyone with it can join as{' '}
            {ROLE_WORD[created.role].toLowerCase()}.
          </p>
          <p className="mt-2 break-all font-mono text-sm">{created.url}</p>
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard.writeText(created.url).then(
                () => setCopied(true),
                () => setCopied(false),
              )
            }
            className="mt-2 min-h-11 rounded-xl border border-fw-line bg-fw-surface px-4 font-semibold text-fw-green-700"
          >
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      ) : null}
    </Card>
  );
}

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Lagos',
  });

function accessSentence(o: OperatorMember): string {
  const { status, until } = o.access;
  if (status === 'ACTIVE') return `Can open this school until ${when(until!)}.`;
  if (status === 'PENDING') return `Asked for access on ${when(o.requestedAt)}.`;
  if (status === 'EXPIRED') return until ? `Access ended on ${when(until)}.` : 'Access has ended.';
  return status === 'DECLINED' ? 'Their request was declined.' : 'Their access was removed.';
}

/** Feewise operators and their access: the school decides who gets in, and for how long (PLAN.md §9). */
function Operators({
  slug,
  operators,
  canDecide,
}: {
  slug: string;
  operators: OperatorMember[];
  canDecide: boolean;
}) {
  const approve = useApproveOperator(slug);
  const end = useEndOperatorAccess(slug);
  const busy = approve.isPending || end.isPending;
  const button =
    'min-h-11 rounded-xl border border-fw-line bg-fw-surface px-4 font-semibold disabled:opacity-60';
  return (
    <section className="mb-8">
      <SectionTitle>Feewise operators</SectionTitle>
      <p className="mb-3 text-fw-muted">
        They set up the school and help when something goes wrong. They never see parents’ full
        phone numbers, their access ends on a date you choose, and everything they do is in the
        audit log.
      </p>
      <ul className="flex flex-col gap-3">
        {operators.map((o) => (
          <li key={o.userId}>
            <Card className="p-4">
              <p className="font-semibold">{o.name}</p>
              <p className="break-all text-fw-muted">{o.email}</p>
              <p className={`mt-1 ${o.access.status === 'PENDING' ? 'text-fw-amber-text' : ''}`}>
                {accessSentence(o)}
              </p>
              {canDecide ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {o.access.status === 'PENDING' || o.access.status === 'EXPIRED' ? (
                    <>
                      {([7, 30] as const).map((days) => (
                        <button
                          key={days}
                          type="button"
                          disabled={busy}
                          onClick={() => approve.mutate({ userId: o.userId, days })}
                          className={`${button} text-fw-green-700`}
                        >
                          Allow for {days} days
                        </button>
                      ))}
                    </>
                  ) : null}
                  {o.access.status === 'PENDING' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => end.mutate({ userId: o.userId, how: 'decline' })}
                      className={`${button} text-fw-ink`}
                    >
                      Decline
                    </button>
                  ) : null}
                  {o.access.status === 'ACTIVE' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => end.mutate({ userId: o.userId, how: 'remove' })}
                      className={`${button} text-fw-clay`}
                    >
                      Remove access now
                    </button>
                  ) : null}
                </div>
              ) : null}
            </Card>
          </li>
        ))}
      </ul>
      {(approve.error ?? end.error) ? (
        <div className="mt-3">
          <ErrorMessage error={approve.error ?? end.error} />
        </div>
      ) : null}
    </section>
  );
}
