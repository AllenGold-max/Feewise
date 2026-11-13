import { formatNaira, formatPercent, type StudentTag } from '@feewise/shared';

const DISCOUNT_WORDS = {
  SCHOLARSHIP: 'Scholarship',
  STAFF: 'Staff child',
  SIBLING: 'Sibling discount',
  OTHER: 'Discount',
} as const;

export function tagLabel(tag: StudentTag): string {
  switch (tag.kind) {
    case 'FEE_ITEM':
      return tag.name;
    case 'DISCOUNT': {
      const amount =
        tag.percentBps !== null
          ? formatPercent(tag.percentBps)
          : tag.amountKobo !== null
            ? formatNaira(tag.amountKobo)
            : '';
      return `${DISCOUNT_WORDS[tag.reason]} ${amount}`.trim();
    }
    case 'ARREARS':
      return `${formatNaira(tag.amountKobo)} from last term`;
  }
}

/** "All classes", "Nursery 1 – Primary 6", or a list when the classes aren't consecutive. */
export function classRange(names: readonly string[], allInOrder: readonly string[]): string {
  if (names.length === 0) return 'No classes';
  if (names.length === allInOrder.length) return 'All classes';
  const positions = names.map((n) => allInOrder.indexOf(n)).sort((a, b) => a - b);
  const consecutive = positions.every((p, i) => i === 0 || p === positions[i - 1]! + 1);
  if (consecutive && names.length >= 3)
    return `${allInOrder[positions[0]!]} – ${allInOrder[positions[positions.length - 1]!]}`;
  return positions.map((p) => allInOrder[p]).join(', ');
}

export function siblingText(count: number): string | null {
  if (count <= 0) return null;
  return count === 1 ? '1 sibling' : `${count} siblings`;
}
