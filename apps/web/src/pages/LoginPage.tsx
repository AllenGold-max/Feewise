import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ErrorMessage } from '../components/ui';
import { useLogin } from '../lib/api';

/** Only same-site paths are followed after signing in, so a crafted link can't send someone elsewhere. */
export const safeNext = (next: string | null) =>
  next && next.startsWith('/') && !next.startsWith('//') ? next : '/';

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate(
      { email, password },
      { onSuccess: () => navigate(safeNext(params.get('next')), { replace: true }) },
    );
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <p className="font-display text-3xl font-semibold text-fw-green-700">Feewise</p>
      <h1 className="mt-6 font-display text-3xl font-semibold text-fw-green-900">Sign in</h1>
      <p className="mt-2 text-fw-muted">Use the email your school invited you with.</p>
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span>Email</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span>Password</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
          />
        </label>
        {login.error ? <ErrorMessage error={login.error} /> : null}
        <button
          type="submit"
          disabled={login.isPending}
          className="min-h-11 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60"
        >
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="mt-6 text-sm text-fw-muted">
        Forgotten your password? Ask your school’s proprietor to send you a new invite.
      </p>
    </main>
  );
}
