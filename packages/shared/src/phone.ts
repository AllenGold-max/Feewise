/** A phone number in E.164 form, e.g. +2348031234417. */
export type E164 = string & { readonly __brand: 'E164' };

// Nigerian mobile numbers: 10 digits after the country code, starting 7, 8 or 9 (070x, 080x, 081x, 090x, 091x).
const NG_MOBILE = /^[789]\d{9}$/;
const INTERNATIONAL = /^[1-9]\d{7,14}$/;
const ALLOWED_CHARACTERS = /^[\d\s+().-]+$/;

/** Reads a phone number as parents and schools write it. Returns null if it isn't a usable number. */
export function normalisePhone(input: string): E164 | null {
  const text = input.trim();
  if (!text || !ALLOWED_CHARACTERS.test(text) || text.indexOf('+', 1) !== -1) return null;

  const digits = text.replace(/\D/g, '');
  if (text.startsWith('+')) {
    if (digits.startsWith('234')) return nigerianMobile(digits.slice(3));
    return INTERNATIONAL.test(digits) ? (`+${digits}` as E164) : null;
  }
  if (digits.startsWith('234') && digits.length >= 13) return nigerianMobile(digits.slice(3));
  return nigerianMobile(digits);
}

/** "0803 123 4417" for Nigerian numbers; other countries stay in E.164. */
export function formatPhone(phone: E164): string {
  const nsn = nigerianNsn(phone);
  return nsn ? `0${nsn.slice(0, 3)} ${nsn.slice(3, 6)} ${nsn.slice(6)}` : phone;
}

/** "0803 *** 4417". Use in PDFs and anywhere a role doesn't strictly need the full number. */
export function maskPhone(phone: E164): string {
  const nsn = nigerianNsn(phone);
  return nsn
    ? `0${nsn.slice(0, 3)} *** ${nsn.slice(6)}`
    : `${phone.slice(0, 4)} *** ${phone.slice(-4)}`;
}

function nigerianMobile(rest: string): E164 | null {
  // Drop the trunk "0" whether it came as 0803... or +234 (0) 803...
  const nsn = rest.length === 11 && rest.startsWith('0') ? rest.slice(1) : rest;
  return NG_MOBILE.test(nsn) ? (`+234${nsn}` as E164) : null;
}

function nigerianNsn(phone: E164): string | null {
  return phone.startsWith('+234') && phone.length === 14 ? phone.slice(4) : null;
}
