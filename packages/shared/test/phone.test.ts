import { describe, expect, it } from 'vitest';
import { formatPhone, maskPhone, normalisePhone, type E164 } from '../src/phone';

describe('normalisePhone', () => {
  it.each([
    '0803 123 4417',
    '08031234417',
    '+2348031234417',
    '2348031234417',
    '+234 (0) 803 123 4417',
    '234-803-123-4417',
    '0803.123.4417',
    '8031234417',
    ' +234 803 123 4417 ',
  ])('reads %j as a Nigerian mobile', (input) => {
    expect(normalisePhone(input)).toBe('+2348031234417');
  });

  it.each([
    ['0901 234 5678', '+2349012345678'],
    ['0701 234 5678', '+2347012345678'],
    ['0812 345 6789', '+2348123456789'],
  ])('accepts other mobile ranges: %s', (input, expected) => {
    expect(normalisePhone(input)).toBe(expected);
  });

  it.each([
    ['+44 7700 900123', '+447700900123'],
    ['+1 (415) 555-0100', '+14155550100'],
  ])('keeps foreign numbers in E.164: %s', (input, expected) => {
    expect(normalisePhone(input)).toBe(expected);
  });

  it.each([
    '',
    '12345',
    '0603 123 4417',
    '080312344',
    '0803123441799',
    'call me',
    '+12',
    '+0803 123 4417',
  ])('rejects %j', (input) => {
    expect(normalisePhone(input)).toBeNull();
  });
});

describe('formatPhone / maskPhone', () => {
  const ng = '+2348031234417' as E164;
  const uk = '+447700900123' as E164;

  it('formats Nigerian numbers the local way', () => {
    expect(formatPhone(ng)).toBe('0803 123 4417');
    expect(formatPhone(uk)).toBe('+447700900123');
  });

  it('masks the middle digits', () => {
    expect(maskPhone(ng)).toBe('0803 *** 4417');
    expect(maskPhone(uk)).toBe('+447 *** 0123');
  });
});
