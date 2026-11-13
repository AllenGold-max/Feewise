import { toKobo } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import { appliedSentence } from './payment-labels';

const child = (name: string) => ({
  studentId: name,
  name,
  className: 'Primary 3',
  amountKobo: toKobo(100),
});

describe('appliedSentence', () => {
  it('says how and to whom a payment was applied', () => {
    expect(
      appliedSentence({
        method: 'DIRECT',
        appliedTo: [child('Chioma Okafor')],
        viaRememberedPayer: false,
      }),
    ).toBe('Full payment for Chioma Okafor');
    expect(
      appliedSentence({
        method: 'INSTALMENT',
        appliedTo: [child('Oluwatobiloba Akinola')],
        viaRememberedPayer: true,
      }),
    ).toBe('Part payment for Oluwatobiloba Akinola (remembered payer)');
    expect(
      appliedSentence({
        method: 'SIBLING',
        appliedTo: [child('Tolu Ani'), child('Dapo Ani'), child('Ife Ani')],
        viaRememberedPayer: false,
      }),
    ).toBe('Shared between children: Tolu Ani, Dapo Ani and Ife Ani');
    expect(appliedSentence({ method: null, appliedTo: [], viaRememberedPayer: false })).toBe('');
  });
});
