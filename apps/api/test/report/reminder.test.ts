import { toKobo, type E164 } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import {
  childrenPossessive,
  parentNameFor,
  renderReminder,
  type ReminderFamily,
} from '../../src/modules/reports/reminder';

const TEMPLATE =
  'Good afternoon {parentName}. This is a gentle reminder from {schoolName} that {childrenNames} school fees for ' +
  '{termName} have a balance of {balance}. You can pay to {accountName}, {bankName} {accountNumber}. Thank you.';

const family = (o: Partial<ReminderFamily> = {}): ReminderFamily => ({
  familyId: 'f1',
  guardians: [
    { fullName: 'Ngozi Okafor', relationship: 'Mother', phone: '+2348031234417' as E164 },
  ],
  children: ['Tobi'],
  balanceKobo: toKobo(10_000_000),
  ...o,
});

const school = {
  template: TEMPLATE,
  schoolName: 'Brookfield Academy',
  termName: 'First Term 2026/2027',
  payment: { accountName: 'Brookfield Academy', bankName: 'GTBank', accountNumber: '0123456789' },
};

describe('parentNameFor', () => {
  it('uses Mrs or Mr with the surname for mothers and fathers', () => {
    expect(parentNameFor({ fullName: 'Ngozi Okafor', relationship: 'Mother' })).toBe('Mrs Okafor');
    expect(parentNameFor({ fullName: 'Emeka  Okafor', relationship: 'father' })).toBe('Mr Okafor');
  });
  it('uses the full name for anyone else', () => {
    expect(parentNameFor({ fullName: 'Aunty Bisi Ade', relationship: 'Guardian' })).toBe(
      'Aunty Bisi Ade',
    );
    expect(parentNameFor({ fullName: 'Bisi Ade', relationship: null })).toBe('Bisi Ade');
  });
});

describe('childrenPossessive', () => {
  it('joins names naturally', () => {
    expect(childrenPossessive(['Tobi'])).toBe('Tobi’s');
    expect(childrenPossessive(['Tobi', 'Kemi'])).toBe('Tobi and Kemi’s');
    expect(childrenPossessive(['Tobi', 'Kemi', 'Ada'])).toBe('Tobi, Kemi and Ada’s');
  });
});

describe('renderReminder', () => {
  it('fills the school’s template', () => {
    const r = renderReminder(school, family());
    expect(r.message).toBe(
      'Good afternoon Mrs Okafor. This is a gentle reminder from Brookfield Academy that Tobi’s school fees for ' +
        'First Term 2026/2027 have a balance of ₦100,000. You can pay to Brookfield Academy, GTBank 0123456789. Thank you.',
    );
    expect(r.phoneMasked).toBe('0803 *** 4417');
    expect(r.parentName).toBe('Mrs Okafor');
  });

  it('links to WhatsApp with the message filled in', () => {
    const r = renderReminder(school, family());
    expect(r.whatsappUrl).toMatch(
      /^https:\/\/wa\.me\/2348031234417\?text=Good%20afternoon%20Mrs%20Okafor\./,
    );
    expect(decodeURIComponent(r.whatsappUrl!.split('?text=')[1]!)).toBe(r.message);
  });

  it('writes to the guardian who has a phone number', () => {
    const r = renderReminder(
      school,
      family({
        guardians: [
          { fullName: 'Emeka Okafor', relationship: 'Father', phone: null },
          { fullName: 'Ngozi Okafor', relationship: 'Mother', phone: '+2348031234417' as E164 },
        ],
      }),
    );
    expect(r.parentName).toBe('Mrs Okafor');
  });

  it('still gives a message to copy when there is no number', () => {
    const r = renderReminder(
      school,
      family({ guardians: [{ fullName: 'Emeka Okafor', relationship: 'Father', phone: null }] }),
    );
    expect(r.whatsappUrl).toBeNull();
    expect(r.phoneMasked).toBeNull();
    expect(r.message).toContain('Mr Okafor');
  });

  it('falls back to "Parent" when the family has no guardian and leaves unknown placeholders alone', () => {
    const r = renderReminder(
      { ...school, template: 'Hello {parentName} {unknown}' },
      family({ guardians: [] }),
    );
    expect(r.message).toBe('Hello Parent {unknown}');
  });
});
