import { formatNaira, type Kobo } from '@feewise/shared';
import type { ReactNode } from 'react';
import { ApiError } from '../lib/api';

export function PageTitle({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="font-display text-3xl leading-tight font-semibold text-fw-green-900 sm:text-4xl">
        {title}
      </h1>
      {subtitle ? <p className="mt-2 text-fw-muted">{subtitle}</p> : null}
    </header>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-fw-line bg-fw-surface p-5 ${className}`}>
      {children}
    </section>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-3 text-xl font-semibold text-fw-ink">{children}</h2>;
}

export function Money({
  kobo,
  compact = false,
  className = '',
}: {
  kobo: Kobo;
  compact?: boolean;
  className?: string;
}) {
  return (
    <span className={`money whitespace-nowrap ${className}`}>{formatNaira(kobo, { compact })}</span>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full bg-fw-cream px-2.5 py-0.5 text-sm text-fw-muted ring-1 ring-fw-line">
      {children}
    </span>
  );
}

export function Loading({ what }: { what: string }) {
  return (
    <p className="py-10 text-center text-fw-muted" role="status">
      Loading {what}…
    </p>
  );
}

export function ErrorMessage({ error }: { error: unknown }) {
  const message =
    error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
  return (
    <div
      className="rounded-2xl border border-fw-clay/30 bg-fw-clay-bg p-5 text-fw-ink"
      role="alert"
    >
      {message}
    </div>
  );
}
