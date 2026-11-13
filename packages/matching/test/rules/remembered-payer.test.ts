import { describe, expect, it } from 'vitest';
import { summary, world } from '../builders';

const tobi = () =>
  world()
    .family('akinola', 'Adewale Akinola', 'Ronke Akinola')
    .student({
      id: 'tobi',
      family: 'akinola',
      first: 'Oluwatobiloba',
      last: 'Akinola',
      knownAs: ['Tobi'],
      fee: 195_000,
      paid: 95_000,
    });

describe('remembered payers', () => {
  it('auto-matches a sender a person confirmed before', () => {
    const o = tobi()
      .remember('SENDER', 'FOLASADE BAKARE', 'akinola', 'tobi')
      .credit('c1', 'NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI', 100_000)
      .outcome('c1');
    expect(summary(o)).toEqual({
      status: 'AUTO_MATCHED',
      method: 'INSTALMENT',
      flags: [],
      allocations: [['tobi', 100_000]],
    });
    expect(o.viaRule).toBe(true);
    expect(o.reasons).toContainEqual({
      code: 'REMEMBERED_PAYER',
      familyId: 'akinola',
      studentId: 'tobi',
      text: 'FOLASADE BAKARE',
    });
  });

  it('auto-matches a remembered narration phrase', () => {
    const o = tobi()
      .remember('NARRATION_PHRASE', 'MUMMY TOBI', 'akinola', 'tobi')
      .credit('c1', 'NIP TRANSFER FROM SOMEONE ELSE / MUMMY TOBI', 100_000)
      .outcome('c1');
    expect(o).toMatchObject({ status: 'AUTO_MATCHED', viaRule: true });
  });

  it('still needs the amount to fit', () => {
    const o = tobi()
      .remember('SENDER', 'FOLASADE BAKARE', 'akinola', 'tobi')
      .credit('c1', 'NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI', 150_000)
      .outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['OVERPAYMENT'],
      allocations: [],
    });
  });

  it('still respects hard flags', () => {
    const o = tobi()
      .remember('SENDER', 'FOLASADE BAKARE', 'akinola', 'tobi')
      .credit('c1', 'NIP TRANSFER FROM FOLASADE BAKARE / UNIFORM FOR TOBI', 30_000)
      .outcome('c1');
    expect(o.flags).toEqual(['NON_FEE_NARRATION']);
  });

  it('is not used for a different sender', () => {
    const o = tobi()
      .remember('SENDER', 'FOLASADE BAKARE', 'akinola', 'tobi')
      .credit('c1', 'NIP TRANSFER FROM FOLAKE BAKARE / MUMMY TOBI', 100_000)
      .outcome('c1');
    expect(o.status).toBe('NEEDS_CONFIRMATION');
  });
});
