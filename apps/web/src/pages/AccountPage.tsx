import { MIN_PASSWORD_LENGTH } from '@feewise/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Card, ErrorMessage, PageTitle } from '../components/ui';
import { useChangePassword, useMe } from '../lib/api';

export function AccountPage() {
  const me = useMe();
  const change = useChangePassword();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [done, setDone] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    change.mutate(
      { currentPassword, newPassword },
      {
        onSuccess: () => {
          setDone(true);
          setCurrentPassword('');
          setNewPassword('');
        },
      },
    );
  };

  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <Link
        to="/"
        className="mb-4 inline-flex min-h-11 items-center font-semibold text-fw-green-700"
      >
        ← Back
      </Link>
      <PageTitle
        title="Change your password"
        subtitle={me.data ? `Signed in as ${me.data.user.email}.` : undefined}
      />
      {done ? (
        <Card className="mb-4 border-fw-ok/30 bg-fw-ok-bg">
          Your password is changed. You’ve been signed out on your other devices.
        </Card>
      ) : null}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span>Current password</span>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span>New password</span>
          <input
            type="password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
          />
          <span className="text-sm text-fw-muted">At least {MIN_PASSWORD_LENGTH} characters.</span>
        </label>
        {change.error ? <ErrorMessage error={change.error} /> : null}
        <button
          type="submit"
          disabled={change.isPending}
          className="min-h-11 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60"
        >
          {change.isPending ? 'Changing…' : 'Change password'}
        </button>
      </form>
    </main>
  );
}
