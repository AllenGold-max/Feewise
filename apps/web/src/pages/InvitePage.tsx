import { MIN_PASSWORD_LENGTH } from '@feewise/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ErrorMessage, Loading } from '../components/ui';
import { useAcceptInvite, useInvitePreview } from '../lib/api';
import { ROLE_WORD } from '../lib/permissions';

export function InvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const preview = useInvitePreview(token);
  const accept = useAcceptInvite(token);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    accept.mutate(preview.data?.hasAccount ? { password } : { name, password }, {
      onSuccess: () => navigate('/', { replace: true }),
    });
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <p className="font-display text-3xl font-semibold text-fw-green-700">Feewise</p>
      {preview.isPending ? (
        <Loading what="your invite" />
      ) : preview.error ? (
        <div className="mt-6">
          <ErrorMessage error={preview.error} />
        </div>
      ) : (
        <>
          <h1 className="mt-6 font-display text-3xl font-semibold text-fw-green-900">
            Join {preview.data.schoolName}
          </h1>
          <p className="mt-2 text-fw-muted">
            You’ve been invited as {ROLE_WORD[preview.data.role].toLowerCase()}, with{' '}
            {preview.data.email}.
          </p>
          <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
            {preview.data.hasAccount ? (
              <p>
                You already have a Feewise account. Enter its password to add this school to it.
              </p>
            ) : (
              <label className="flex flex-col gap-1">
                <span>Your name</span>
                <input
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
                />
              </label>
            )}
            <label className="flex flex-col gap-1">
              <span>{preview.data.hasAccount ? 'Your password' : 'Choose a password'}</span>
              <input
                type="password"
                required
                minLength={preview.data.hasAccount ? 1 : MIN_PASSWORD_LENGTH}
                autoComplete={preview.data.hasAccount ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
              />
              {preview.data.hasAccount ? null : (
                <span className="text-sm text-fw-muted">
                  At least {MIN_PASSWORD_LENGTH} characters. A short sentence is easy to remember.
                </span>
              )}
            </label>
            {accept.error ? <ErrorMessage error={accept.error} /> : null}
            <button
              type="submit"
              disabled={accept.isPending}
              className="min-h-11 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60"
            >
              {accept.isPending ? 'Joining…' : `Join ${preview.data.schoolName}`}
            </button>
          </form>
        </>
      )}
    </main>
  );
}
