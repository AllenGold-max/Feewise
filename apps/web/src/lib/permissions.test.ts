import { describe, expect, it } from 'vitest';
import { abilitiesFor } from './permissions';

describe('manual payment access', () => {
  it('lets bursars and proprietors record payments, but not operators', () => {
    expect(abilitiesFor('BURSAR').recordManualPayments).toBe(true);
    expect(abilitiesFor('PROPRIETOR').recordManualPayments).toBe(true);
    expect(abilitiesFor('OPERATOR').recordManualPayments).toBe(false);
    expect(abilitiesFor(null).recordManualPayments).toBe(false);
  });
});
