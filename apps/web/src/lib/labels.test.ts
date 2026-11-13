import { toKobo } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import { classRange, siblingText, tagLabel } from './labels';

describe('tagLabel', () => {
  it('names fee items as they are', () => {
    expect(tagLabel({ kind: 'FEE_ITEM', name: 'School bus' })).toBe('School bus');
  });

  it('describes discounts in plain words', () => {
    expect(
      tagLabel({ kind: 'DISCOUNT', reason: 'SCHOLARSHIP', percentBps: 5_000, amountKobo: null }),
    ).toBe('Scholarship 50%');
    expect(
      tagLabel({ kind: 'DISCOUNT', reason: 'STAFF', percentBps: 2_500, amountKobo: null }),
    ).toBe('Staff child 25%');
    expect(
      tagLabel({ kind: 'DISCOUNT', reason: 'SIBLING', percentBps: 1_000, amountKobo: null }),
    ).toBe('Sibling discount 10%');
    expect(
      tagLabel({
        kind: 'DISCOUNT',
        reason: 'OTHER',
        percentBps: null,
        amountKobo: toKobo(1_000_000),
      }),
    ).toBe('Discount ₦10,000');
  });

  it('describes arrears as money carried over', () => {
    expect(tagLabel({ kind: 'ARREARS', amountKobo: toKobo(4_500_000) })).toBe(
      '₦45,000 from last term',
    );
  });
});

describe('classRange', () => {
  const all = ['Nursery 1', 'Nursery 2', 'Primary 1', 'Primary 2', 'JSS 1'];

  it('says "All classes" when every class is included', () => {
    expect(classRange(all, all)).toBe('All classes');
  });

  it('shows a run of consecutive classes as a range', () => {
    expect(classRange(['Nursery 1', 'Nursery 2', 'Primary 1'], all)).toBe('Nursery 1 – Primary 1');
  });

  it('lists classes that are not consecutive', () => {
    expect(classRange(['Nursery 1', 'Primary 2'], all)).toBe('Nursery 1, Primary 2');
    expect(classRange(['JSS 1'], all)).toBe('JSS 1');
    expect(classRange([], all)).toBe('No classes');
  });
});

describe('siblingText', () => {
  it.each([
    [0, null],
    [1, '1 sibling'],
    [2, '2 siblings'],
  ])('%d -> %s', (n, expected) => {
    expect(siblingText(n)).toBe(expected);
  });
});
