import { describe, expect, it } from 'vitest';
import { guardianMatches, jaroWinkler, matchFirstName, nameTokens } from '../../src/names/match';

describe('matchFirstName', () => {
  it.each([
    ['TOBI', 'Oluwatobiloba', [], 'NICKNAME'],
    ['TOBILOBA', 'Oluwatobiloba', [], 'NICKNAME'],
    ['OPE', 'Opeyemi', [], 'NICKNAME'],
    ['ADA', 'Adaeze', [], 'NICKNAME'],
    ['CHIDI', 'Chidiebere', [], 'NICKNAME'],
    ['FEMI', 'Oluwafemi', [], 'NICKNAME'],
    ['FUNMI', 'Olufunmilayo', [], 'NICKNAME'],
    ['KEMI', 'Oluwakemi', [], 'NICKNAME'],
    ['DAYO', 'Adedayo', [], 'NICKNAME'],
    ['SEUN', 'Oluwaseun', [], 'NICKNAME'],
    ['TUNDE', 'Babatunde', [], 'NICKNAME'],
    ['EMEKA', 'Chukwuemeka', [], 'NICKNAME'],
    ['NKEM', 'Nkemdirim', [], 'NICKNAME'],
    ['BISI', 'Olabisi', [], 'NICKNAME'],
    ['TOLU', 'Toluwani', [], 'NICKNAME'], // prefix of 4+ letters
    ['DAMI', 'Damilola', [], 'NICKNAME'],
    ['BOLA', 'Abimbola', ['Bola'], 'NICKNAME'], // school-given knownAs
    ['CHIOMA', 'Chioma', [], 'EXACT'],
    ['CHIOMMA', 'Chioma', [], 'CLOSE'], // typo
    ['OYINKANSOLLA', 'Oyinkansola', [], 'CLOSE'],
  ] as const)('%s matches %s (%s)', (token, first, knownAs, how) => {
    expect(matchFirstName(token, first, [...knownAs])).toBe(how);
  });

  it.each([
    ['ADA', 'Adeyemi'],
    ['TOB', 'Tobiloba'], // 3-letter prefixes only count when they're known nicknames
    ['CHI', 'Chioma'],
    ['FEES', 'Feyisara'],
    ['CHINEDU', 'Chidiebere'],
    ['EBUKA', 'Ebube'],
    ['GRACE', 'Gracious'],
    ['JOY', 'Joyce'],
  ])('%s does not match %s', (token, first) => {
    expect(matchFirstName(token, first, [])).toBeNull();
  });
});

describe('guardianMatches', () => {
  it.each([
    ['FUNKE ADEYEMI', 'Funke Adeyemi'],
    ['ADEYEMI FUNKE', 'Funke Adeyemi'],
    ['MRS FUNKE ADEYEMI', 'Funke Adeyemi'],
    ['ALHAJI MUSA DANJUMA', 'Musa Danjuma'],
    ['ENGR CHUKWUDI OKORO E', 'Chukwudi Okoro'], // one stray initial
    ['FUNKE ADEYEMMI', 'Funke Adeyemi'], // typo
  ])('%s is %s', (sender, guardian) => {
    expect(guardianMatches(nameTokens(sender), guardian)).toBe(true);
  });

  it.each([
    ['FUNKE ADEYEMI', 'Funmi Adeyemi'],
    ['ADEBAYO M A', 'Kunle Adebayo'],
    ['FOLASADE BAKARE', 'Ronke Akinola'],
    ['ADEYEMI', 'Funke Adeyemi'],
    ['FUNKE BOLA ADEYEMI OKAFOR', 'Funke Adeyemi'],
  ])('%s is not %s', (sender, guardian) => {
    expect(guardianMatches(nameTokens(sender), guardian)).toBe(false);
  });
});

describe('nameTokens', () => {
  it('drops honorifics and punctuation', () => {
    expect(nameTokens('Mrs. Folake  Adeyemi-Bello')).toEqual(['FOLAKE', 'ADEYEMI', 'BELLO']);
    expect(nameTokens('CHIEF (DR) OBI')).toEqual(['OBI']);
  });
});

describe('jaroWinkler', () => {
  it('scores identical strings 1 and unrelated ones low', () => {
    expect(jaroWinkler('CHIOMA', 'CHIOMA')).toBe(1);
    expect(jaroWinkler('CHIOMA', 'CHIOMMA')).toBeGreaterThan(0.92);
    expect(jaroWinkler('CHIOMA', 'BELLO')).toBeLessThan(0.6);
  });
});
