import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Card, ErrorMessage, Loading, PageTitle } from '../components/ui';
import { useAbilities, useDeleteAction, useDeleteRequest } from '../lib/api';

export function SettingsPage() {
  const { slug = '' } = useParams();
  const { can } = useAbilities(slug);

  return (
    <>
      <PageTitle title="Settings" />
      {can.requestDelete || can.confirmDelete ? (
        <DeleteEverything slug={slug} />
      ) : (
        <Card>There’s nothing here for your role yet.</Card>
      )}
    </>
  );
}

function DeleteEverything({ slug }: { slug: string }) {
  const navigate = useNavigate();
  const { can } = useAbilities(slug);
  const status = useDeleteRequest(slug);
  const ask = useDeleteAction(slug, 'delete-request');
  const cancel = useDeleteAction(slug, 'delete-request/cancel');
  const confirm = useDeleteAction(slug, 'delete');
  const [typed, setTyped] = useState('');

  if (status.isPending) return <Loading what="settings" />;
  if (status.error) return <ErrorMessage error={status.error} />;
  const { schoolName, requestedAt, requestedByName } = status.data;
  const matches = typed.trim().toLowerCase() === schoolName.toLowerCase();
  const error = ask.error ?? cancel.error ?? confirm.error;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!requestedAt && can.requestDelete)
      ask.mutate({ schoolName: typed }, { onSuccess: () => setTyped('') });
    if (requestedAt && can.confirmDelete)
      confirm.mutate({ schoolName: typed }, { onSuccess: () => navigate('/', { replace: true }) });
  };
  const showForm = (!requestedAt && can.requestDelete) || (requestedAt && can.confirmDelete);

  return (
    <Card className="border-fw-clay/40">
      <h2 className="text-xl font-semibold text-fw-clay">Delete everything</h2>
      <p className="mt-2">
        This removes {schoolName} from Feewise for good: students, parents, statements, payments,
        reports, and the accounts of people who only use this school. It can’t be undone. A record
        that the school was deleted is kept.
      </p>
      <p className="mt-2 text-fw-muted">
        It takes two people: the proprietor asks, then the Feewise operator confirms.
      </p>

      {requestedAt ? (
        <p className="mt-4 rounded-xl bg-fw-clay-bg p-3">
          {requestedByName ?? 'The proprietor'} asked to delete everything on{' '}
          {new Date(requestedAt).toLocaleString('en-NG', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Africa/Lagos',
          })}
          .{' '}
          {can.confirmDelete
            ? 'Confirm below to delete it now.'
            : 'Your Feewise operator will confirm it.'}
        </p>
      ) : !can.requestDelete ? (
        <p className="mt-4 text-fw-muted">The proprietor hasn’t asked to delete this school.</p>
      ) : null}

      {showForm ? (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span>
              Type <strong>{schoolName}</strong> to {requestedAt ? 'confirm' : 'ask'}
            </span>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
            />
          </label>
          <button
            type="submit"
            disabled={!matches || ask.isPending || confirm.isPending}
            className="min-h-11 rounded-xl bg-fw-clay px-5 font-semibold text-white disabled:opacity-50 sm:self-start"
          >
            {requestedAt
              ? confirm.isPending
                ? 'Deleting…'
                : `Delete ${schoolName} now`
              : ask.isPending
                ? 'Asking…'
                : 'Ask to delete everything'}
          </button>
        </form>
      ) : null}

      {requestedAt ? (
        <button
          type="button"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate({})}
          className="mt-3 min-h-11 rounded-xl border border-fw-line bg-fw-surface px-5 font-semibold text-fw-ink hover:bg-fw-cream"
        >
          Keep the school (cancel the request)
        </button>
      ) : null}
      {error ? (
        <div className="mt-3">
          <ErrorMessage error={error} />
        </div>
      ) : null}
    </Card>
  );
}
