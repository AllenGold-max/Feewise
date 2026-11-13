import type { Reminder } from '@feewise/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, Money, PageTitle } from '../components/ui';
import { useAbilities, useReminders } from '../lib/api';

export function RemindersPage() {
  const { slug = '' } = useParams();
  const { can, role } = useAbilities(slug);
  if (role && !can.fullPhones) {
    return (
      <Card>
        Reminders carry parents’ full phone numbers, so only the school’s own staff can see them.
      </Card>
    );
  }
  return <Reminders slug={slug} />;
}

function Reminders({ slug }: { slug: string }) {
  const { data, error, isPending } = useReminders(slug);

  if (isPending) return <Loading what="reminders" />;
  if (error) return <ErrorMessage error={error} />;

  return (
    <>
      <PageTitle
        title="Reminders"
        subtitle={
          data.length === 0
            ? 'No reminders are needed: every family has paid in full.'
            : `A polite message for each of the ${data.length === 1 ? 'family' : `${data.length} families`} who still owe. Copy it into WhatsApp, or open WhatsApp with it ready to send.`
        }
      />
      <Link
        to="../who-owes"
        relative="path"
        className="mb-5 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
      >
        ← Who still owes
      </Link>
      <ul className="flex flex-col gap-4">
        {data.map((r) => (
          <li key={r.familyId}>
            <ReminderCard reminder={r} />
          </li>
        ))}
      </ul>
    </>
  );
}

function ReminderCard({ reminder: r }: { reminder: Reminder }) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(r.message);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{r.parentName}</p>
          <p className="text-fw-muted">
            For {r.children.join(', ')}
            {r.phoneMasked ? ` · ${r.phoneMasked}` : ' · no phone number on file'}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <Money kobo={r.balanceKobo} className="font-semibold text-fw-clay" />
          <p className="text-sm text-fw-muted">balance</p>
        </div>
      </div>
      <p className="mt-3 rounded-xl bg-fw-cream p-3 whitespace-pre-line">{r.message}</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => void copy()}
          className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-green-700 hover:bg-fw-cream"
        >
          {copied === 'yes' ? 'Copied' : 'Copy message'}
        </button>
        {r.whatsappUrl ? (
          <a
            href={r.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center justify-center rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900"
          >
            Open in WhatsApp
          </a>
        ) : null}
      </div>
      {copied === 'failed' ? (
        <p className="mt-2 text-sm text-fw-clay">
          Your browser didn’t allow copying. Select the message and copy it by hand.
        </p>
      ) : null}
    </Card>
  );
}
