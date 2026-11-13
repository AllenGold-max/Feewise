// Banks as Nigerian schools usually name them. Checked in order, so longer names come before ones they contain.
const BANKS: Array<[RegExp, string]> = [
  [/GUARANTY TRUST|\bGTBANK\b|\bGTCO\b/, 'GTBank'],
  [/ACCESS BANK/, 'Access Bank'],
  [/ZENITH/, 'Zenith Bank'],
  [/UNITED BANK FOR AFRICA|\bUBA\b/, 'UBA'],
  [/FIRST CITY MONUMENT|\bFCMB\b/, 'FCMB'],
  [/FIRST BANK/, 'First Bank'],
  [/FIDELITY/, 'Fidelity Bank'],
  [/STANBIC/, 'Stanbic IBTC'],
  [/STERLING/, 'Sterling Bank'],
  [/\bWEMA\b|\bALAT\b/, 'Wema Bank'],
  [/POLARIS/, 'Polaris Bank'],
  [/UNION BANK/, 'Union Bank'],
  [/ECOBANK/, 'Ecobank'],
  [/KEYSTONE/, 'Keystone Bank'],
  [/PROVIDUS/, 'Providus Bank'],
  [/MONIEPOINT/, 'Moniepoint'],
  [/\bOPAY\b/, 'OPay'],
  [/\bKUDA\b/, 'Kuda'],
  [/PALMPAY/, 'PalmPay'],
];

/** The bank named in a statement's preamble (the rows above the header), or null. */
export function guessBankName(preamble: readonly string[][]): string | null {
  const text = preamble.flat().join(' ').toUpperCase();
  return BANKS.find(([re]) => re.test(text))?.[1] ?? null;
}
