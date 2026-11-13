/** Integer kobo. Never a float, and never a bigint outside the repository boundary. */
export type Kobo = number & { readonly __brand: 'Kobo' };

export type FormatNairaOptions = {
  /** Show kobo, e.g. ₦1,234.50. Use on transaction details only. */
  kobo?: boolean;
  /** Abbreviate amounts of ₦1m and over, e.g. ₦13.4m. Use for summary figures. */
  compact?: boolean;
};

export function toKobo(value: number): Kobo {
  if (!Number.isSafeInteger(value)) throw new RangeError('Kobo must be a safe integer');
  return value as Kobo;
}

/** Postgres BIGINT -> Kobo. Call only at the repository boundary. */
export function fromDbKobo(value: bigint): Kobo {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Amount from the database is too large');
  }
  return Number(value) as Kobo;
}

/** Kobo -> Postgres BIGINT. Call only at the repository boundary. */
export function toDbKobo(amount: Kobo): bigint {
  return BigInt(amount);
}

const AMOUNT = /^(-)?(?:₦|NGN)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parses an amount as written on a statement ("1,234.50", "₦185,000", "NGN 185,000.00") into kobo,
 * using string arithmetic only. Returns null if the text isn't a clean amount.
 */
export function parseNairaToKobo(text: string): Kobo | null {
  const match = AMOUNT.exec(text.trim().toUpperCase());
  if (!match) return null;
  const [, minus, nairaPart, koboPart] = match;
  const digits = (nairaPart ?? '').replace(/,/g, '') + (koboPart ?? '').padEnd(2, '0');
  const value = BigInt(digits);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  if (value === 0n) return 0 as Kobo;
  return fromDbKobo(minus ? -value : value);
}

export function formatNaira(amount: Kobo, options: FormatNairaOptions = {}): string {
  const abs = BigInt(Math.abs(amount));
  const sign = amount < 0 ? '-' : '';

  if (options.kobo) {
    return `${sign}₦${groupThousands(abs / 100n)}.${(abs % 100n).toString().padStart(2, '0')}`;
  }

  const naira = divideRoundHalfUp(abs, 100n);
  const shownSign = naira === 0n ? '' : sign;
  if (options.compact && naira >= 1_000_000n) {
    const tenthsOfMillion = divideRoundHalfUp(naira, 100_000n);
    if (tenthsOfMillion < 10_000n) return `${shownSign}₦${formatTenths(tenthsOfMillion)}m`;
    return `${shownSign}₦${formatTenths(divideRoundHalfUp(naira, 100_000_000n))}bn`;
  }
  return `${shownSign}₦${groupThousands(naira)}`;
}

/**
 * Splits a total across parts in proportion to the weights (largest-remainder method), so the parts
 * always sum exactly to the total. Leftover kobo go to the largest remainders, earliest part first on ties.
 */
export function splitKobo(total: Kobo, weights: readonly Kobo[]): Kobo[] {
  if (total < 0) throw new RangeError('Cannot split a negative amount');
  if (weights.length === 0) throw new RangeError('Need at least one weight');
  if (weights.some((w) => w < 0)) throw new RangeError('Weights cannot be negative');

  const sumOfWeights = weights.reduce((acc, w) => acc + BigInt(w), 0n);
  if (sumOfWeights === 0n) throw new RangeError('Weights cannot all be zero');

  const t = BigInt(total);
  const parts = weights.map((w) => (t * BigInt(w)) / sumOfWeights);
  const byRemainder = weights
    .map((w, index) => ({ index, remainder: t * BigInt(w) - parts[index]! * sumOfWeights }))
    .sort((a, b) =>
      a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
    );

  let leftover = t - parts.reduce((acc, p) => acc + p, 0n);
  for (let i = 0; leftover > 0n; i++, leftover--) {
    const index = byRemainder[i]!.index;
    parts[index] = parts[index]! + 1n;
  }
  return parts.map((p) => fromDbKobo(p));
}

export function sumKobo(amounts: readonly Kobo[]): Kobo {
  return toKobo(amounts.reduce<number>((acc, a) => acc + a, 0));
}

/** part / whole in basis points (10000 = 100%), rounded half up. 0 when whole is 0. */
export function ratioBps(part: Kobo, whole: Kobo): number {
  if (part < 0 || whole < 0) throw new RangeError('ratioBps expects non-negative amounts');
  if (whole === 0) return 0;
  return Number(divideRoundHalfUp(BigInt(part) * 10_000n, BigInt(whole)));
}

/** amount × bps / 10000, rounded half up. */
export function applyBps(amount: Kobo, bps: number): Kobo {
  if (amount < 0) throw new RangeError('applyBps expects a non-negative amount');
  if (!Number.isInteger(bps) || bps < 0)
    throw new RangeError('Basis points must be a non-negative integer');
  return fromDbKobo(divideRoundHalfUp(BigInt(amount) * BigInt(bps), 10_000n));
}

/** Basis points as a whole percent for display, e.g. 7150 -> "72%". */
export function formatPercent(bps: number): string {
  if (!Number.isInteger(bps) || bps < 0)
    throw new RangeError('Basis points must be a non-negative integer');
  return `${divideRoundHalfUp(BigInt(bps), 100n)}%`;
}

function divideRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator * 2n + denominator) / (denominator * 2n);
}

function groupThousands(n: bigint): string {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatTenths(tenths: bigint): string {
  const whole = groupThousands(tenths / 10n);
  const fraction = tenths % 10n;
  return fraction === 0n ? whole : `${whole}.${fraction}`;
}
