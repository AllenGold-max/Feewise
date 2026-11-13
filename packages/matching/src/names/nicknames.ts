// Short forms Nigerian parents write, and the formal names they stand for. Matching works both ways: a narration
// may say "TOBI" for Oluwatobiloba, or the school may have registered "Tobi" when the parent writes "TOBILOBA".
// Add to this list freely; it's data. Schools can also set `knownAs` per student, and remembered payers cover the rest.

const GROUPS: Record<string, string[]> = {
  TOBI: ['TOBILOBA', 'OLUWATOBI', 'OLUWATOBILOBA', 'TOBILIYI'],
  OPE: ['OPEYEMI', 'OPEOLUWA'],
  ADA: ['ADAEZE', 'ADANNA', 'ADAOBI', 'ADAUGO'],
  CHIDI: ['CHIDIEBERE', 'CHIDINMA', 'CHIDIEBUBE'],
  FEMI: ['OLUWAFEMI', 'FEMIDAYO'],
  FUNMI: ['OLUFUNMILAYO', 'FUNMILAYO', 'OLUWAFUNMILAYO'],
  KEMI: ['OLUWAKEMI', 'KEMISOLA'],
  DAYO: ['ADEDAYO', 'OLADAYO'],
  SEUN: ['OLUWASEUN'],
  TUNDE: ['BABATUNDE', 'ADETUNDE'],
  NKEM: ['NKEMDIRIM', 'NKEMJIKA'],
  EMEKA: ['CHUKWUEMEKA'],
  BISI: ['OLABISI'],
  YEMI: ['OLUYEMI', 'OLAYEMI'],
  DAMI: ['DAMILOLA', 'OLUWADAMILOLA'],
  TOLU: ['TOLUWANI', 'TOLULOPE', 'TOLUWALOPE', 'TOLUWANIMI'],
  IFE: ['IFEOLUWA', 'IFEDAYO'],
  BUKKY: ['BUKOLA', 'OLUWABUKOLA'],
  JIDE: ['BABAJIDE', 'OLAJIDE'],
  KUNLE: ['OLAKUNLE', 'ADEKUNLE'],
  GBENGA: ['OLUWAGBENGA', 'ADEGBENGA'],
  TOYIN: ['OLUWATOYIN'],
  LOLA: ['OMOLOLA', 'ADELOLA'],
  UCHE: ['UCHENNA', 'UCHECHUKWU'],
  AMAKA: ['CHIAMAKA', 'NWAMAKA'],
  UGO: ['UGOCHUKWU'],
  SOMTO: ['SOMTOCHUKWU'],
  KOSI: ['KOSISOCHUKWU'],
  EBUKA: ['CHUKWUEBUKA'],
  KACHI: ['KAMSIYOCHUKWU', 'KACHUKWU'],
  SEYI: ['OLUWASEYI'],
  SHOLA: ['OLUWASHOLA', 'ADESHOLA'],
  WALE: ['ADEWALE', 'OLAWALE'],
  SADE: ['FOLASADE', 'OLASADE'],
  DEBO: ['ADEBOWALE'],
  NEDU: ['CHINEDU'],
};

const FORMAL_TO_SHORT = new Map<string, Set<string>>();
for (const [short, formals] of Object.entries(GROUPS)) {
  for (const formal of formals) {
    if (!FORMAL_TO_SHORT.has(formal)) FORMAL_TO_SHORT.set(formal, new Set());
    FORMAL_TO_SHORT.get(formal)!.add(short);
  }
}

/** True when one of the two (uppercase) names is a known short form of the other. */
export function isNickname(a: string, b: string): boolean {
  return Boolean(FORMAL_TO_SHORT.get(b)?.has(a) || FORMAL_TO_SHORT.get(a)?.has(b));
}
