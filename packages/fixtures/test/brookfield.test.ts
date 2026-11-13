import { expectedForEnrolment, normalisePhone, toKobo, type Kobo } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import {
  generateBrookfield,
  type AnswerKeyEntry,
  type BrookfieldFixture,
  type StatementRow,
} from '../src/brookfield';
import { statementToCsv, statementToXlsx } from '../src/statement-files';

const fx: BrookfieldFixture = generateBrookfield();
const sept = fx.september;
const credits = sept.rows.filter(
  (r): r is StatementRow & { creditKobo: Kobo } => r.creditKobo !== null,
);
const keyByRef = new Map(sept.answerKey.map((e) => [e.rowRef, e]));
const studentByRef = new Map(fx.students.map((s) => [s.ref, s]));
const fullName = (ref: string) => {
  const s = studentByRef.get(ref)!;
  return `${s.firstName} ${s.lastName}`;
};
const tricky = (flag: string) => {
  const entry = sept.answerKey.find(
    (e) => e.expected.status === 'NEEDS_CONFIRMATION' && e.expected.flag === flag,
  );
  if (!entry) throw new Error(`no tricky credit with flag ${flag}`);
  const row = sept.rows.find((r) => r.ref === entry.rowRef)!;
  return { entry, row };
};
const likely = (entry: AnswerKeyEntry) =>
  entry.expected.status === 'NEEDS_CONFIRMATION' ? entry.expected.likelyStudentRefs : [];

describe('determinism', () => {
  it('produces identical output for the same seed', () => {
    expect(JSON.stringify(generateBrookfield())).toBe(JSON.stringify(fx));
  });

  it('produces different people for a different seed', () => {
    const other = generateBrookfield(12345);
    expect(other.students.map((s) => s.firstName)).not.toEqual(fx.students.map((s) => s.firstName));
  });
});

describe('school, term, classes and fees', () => {
  it('is Brookfield Academy, First Term 2026/2027', () => {
    expect(fx.school).toEqual({ name: 'Brookfield Academy', slug: 'brookfield-academy' });
    expect(fx.term).toEqual({
      session: '2026/2027',
      name: 'FIRST',
      startsOn: '2026-09-08',
      endsOn: '2026-12-18',
    });
  });

  it('has the 11 classes and termly fees from PLAN.md §7', () => {
    expect(fx.classes.map((c) => [c.name, c.code, c.feeKobo])).toEqual([
      ['Nursery 1', 'NUR1', 16_500_000],
      ['Nursery 2', 'NUR2', 17_000_000],
      ['Primary 1', 'PRY1', 18_500_000],
      ['Primary 2', 'PRY2', 19_000_000],
      ['Primary 3', 'PRY3', 19_500_000],
      ['Primary 4', 'PRY4', 20_000_000],
      ['Primary 5', 'PRY5', 21_000_000],
      ['Primary 6', 'PRY6', 21_500_000],
      ['JSS 1', 'JSS1', 24_500_000],
      ['JSS 2', 'JSS2', 25_500_000],
      ['JSS 3', 'JSS3', 26_500_000],
    ]);
    expect(fx.classes.find((c) => c.code === 'NUR2')!.aliases).toContain('NUR 2');
  });

  it('offers bus (₦60,000) and feeding (₦35,000), and no combination of them is ₦45,000', () => {
    expect(fx.feeItems.map((i) => [i.name, i.amountKobo])).toEqual([
      ['School bus', 6_000_000],
      ['Feeding', 3_500_000],
    ]);
    const [bus, feeding] = fx.feeItems.map((i) => i.amountKobo);
    expect([bus, feeding, bus! + feeding!]).not.toContain(4_500_000);
  });
});

describe('students, families and guardians', () => {
  it('has 236 students, 20–23 per class', () => {
    expect(fx.students).toHaveLength(236);
    for (const c of fx.classes) {
      const n = fx.students.filter((s) => s.classRef === c.ref).length;
      expect(n).toBeGreaterThanOrEqual(20);
      expect(n).toBeLessThanOrEqual(23);
    }
  });

  it('gives every student a unique name and student ID', () => {
    expect(new Set(fx.students.map((s) => `${s.firstName} ${s.lastName}`)).size).toBe(236);
    expect(new Set(fx.students.map((s) => s.externalId)).size).toBe(236);
  });

  it('stores each student’s expected fee exactly as expectedForEnrolment computes it', () => {
    for (const s of fx.students) {
      const cls = fx.classes.find((c) => c.ref === s.classRef)!;
      const items = fx.feeItems.filter((i) => s.feeItemRefs.includes(i.ref));
      expect(items.every((i) => i.classRefs.includes(s.classRef))).toBe(true);
      const recomputed = expectedForEnrolment({
        classFeeKobo: cls.feeKobo,
        feeItemsKobo: items.map((i) => i.amountKobo),
        discounts: s.discount ? [{ kind: 'PERCENT', percentBps: s.discount.percentBps }] : [],
        openingBalanceKobo: s.openingBalanceKobo,
      });
      expect(s.expectedKobo).toBe(recomputed.expectedKobo);
    }
  });

  it('has 4 half scholarships, 3 staff-child discounts and 10–20 students with arrears', () => {
    expect(
      fx.students.filter(
        (s) => s.discount?.reason === 'SCHOLARSHIP' && s.discount.percentBps === 5_000,
      ),
    ).toHaveLength(4);
    expect(
      fx.students.filter((s) => s.discount?.reason === 'STAFF' && s.discount.percentBps === 2_500),
    ).toHaveLength(3);
    const arrears = fx.students.filter((s) => s.openingBalanceKobo > 0).length;
    expect(arrears).toBeGreaterThanOrEqual(10);
    expect(arrears).toBeLessThanOrEqual(20);
  });

  it('has about 30 sibling families of 2–3 children', () => {
    const sizes = fx.families.map((f) => fx.students.filter((s) => s.familyRef === f.ref).length);
    expect(sizes.every((n) => n >= 1 && n <= 3)).toBe(true);
    const siblingFamilies = sizes.filter((n) => n >= 2).length;
    expect(siblingFamilies).toBeGreaterThanOrEqual(25);
    expect(siblingFamilies).toBeLessThanOrEqual(35);
  });

  it('gives every family a guardian with a unique name and a valid, unique, non-mobile 0800 phone', () => {
    for (const f of fx.families) expect(fx.guardians.some((g) => g.familyRef === f.ref)).toBe(true);
    expect(new Set(fx.guardians.map((g) => g.fullName)).size).toBe(fx.guardians.length);
    expect(new Set(fx.guardians.map((g) => g.phone)).size).toBe(fx.guardians.length);
    for (const g of fx.guardians) {
      expect(normalisePhone(g.phone)).toBe(g.phone);
      expect(g.phone.startsWith('+234800')).toBe(true);
    }
  });

  it('has 10–25% of guardians with a different surname from their children', () => {
    const differ = fx.guardians.filter((g) => {
      const kids = fx.students.filter((s) => s.familyRef === g.familyRef);
      return !kids.some((k) => g.fullName.endsWith(` ${k.lastName}`));
    }).length;
    const share = differ / fx.guardians.length;
    expect(share).toBeGreaterThanOrEqual(0.1);
    expect(share).toBeLessThanOrEqual(0.25);
  });

  it('reserves the tricky names so flags fire for the intended reason only', () => {
    const first = (prefix: string) =>
      fx.students.filter((s) => s.firstName.toUpperCase().startsWith(prefix));
    expect(
      fx.students.filter((s) => /^(oluwa)?tob/i.test(s.firstName)).map((s) => fullName(s.ref)),
    ).toEqual(['Oluwatobiloba Akinola']);
    expect(first('CHIDI').map((s) => fullName(s.ref))).toEqual(['Chidiebere Okonkwo']);
    expect(first('ADA').map((s) => fullName(s.ref))).toEqual(['Adaeze Okonkwo']);
    const adebayoFamilies = new Set(
      fx.students.filter((s) => s.lastName === 'Adebayo').map((s) => s.familyRef),
    );
    expect(adebayoFamilies.size).toBe(2);
    expect(fx.guardians.some((g) => /folasade|bakare/i.test(g.fullName))).toBe(false);
    expect(fx.students.some((s) => /bakare/i.test(s.lastName))).toBe(false);
  });
});

describe('September statement', () => {
  it('has 247 credits plus some debits, in time order, inside the statement period', () => {
    expect(credits).toHaveLength(247);
    expect(sept.rows.filter((r) => r.debitKobo !== null).length).toBeGreaterThanOrEqual(10);
    expect(sept.period).toEqual({ start: '2026-09-01', end: '2026-09-30' });
    const times = sept.rows.map((r) => r.postedAt);
    expect([...times].sort()).toEqual(times);
    for (const r of sept.rows) {
      expect(r.valueDate >= '2026-09-01' && r.valueDate <= '2026-09-30').toBe(true);
      expect(r.postedAt.endsWith('+01:00')).toBe(true);
      expect(r.postedAt.slice(0, 10)).toBe(r.valueDate);
    }
    expect(new Set(sept.rows.map((r) => r.ref)).size).toBe(sept.rows.length);
  });

  it('keeps a running balance that adds up', () => {
    let balance = sept.openingBalanceKobo as number;
    for (const r of sept.rows) {
      balance += (r.creditKobo ?? 0) - (r.debitKobo ?? 0);
      expect(r.balanceKobo).toBe(balance);
    }
  });

  it('has exactly one answer-key entry per credit', () => {
    expect(sept.answerKey).toHaveLength(247);
    expect(new Set(sept.answerKey.map((e) => e.rowRef))).toEqual(
      new Set(credits.map((c) => c.ref)),
    );
  });
});

describe('September answer key', () => {
  const auto = sept.answerKey.filter((e) => e.expected.status === 'AUTO_MATCHED');
  const flagged = sept.answerKey.filter((e) => e.expected.status === 'NEEDS_CONFIRMATION');

  it('expects 240 auto-matched and exactly the 7 tricky credits flagged', () => {
    expect(auto).toHaveLength(240);
    expect(
      flagged
        .map((e) => (e.expected.status === 'NEEDS_CONFIRMATION' ? e.expected.flag : ''))
        .sort(),
    ).toEqual([
      'AMBIGUOUS_FAMILY',
      'CASH_DEPOSIT_CLASS_ONLY',
      'COMPANY_PAYER_NO_CHILD',
      'NON_FEE_NARRATION',
      'POSSIBLE_DUPLICATE',
      'SIBLING_AMOUNT_MISMATCH',
      'WEAK_IDENTITY',
    ]);
    expect(flagged.every((e) => e.category === 'TRICKY')).toBe(true);
  });

  it('has 128 direct, 87 instalment and 25 sibling credits', () => {
    const count = (method: string) =>
      auto.filter((e) => e.expected.status === 'AUTO_MATCHED' && e.expected.method === method)
        .length;
    expect(count('DIRECT')).toBe(128);
    expect(count('INSTALMENT')).toBe(87);
    expect(count('SIBLING')).toBe(25);
  });

  it('allocates every auto-matched credit exactly, to real students', () => {
    for (const e of auto) {
      if (e.expected.status !== 'AUTO_MATCHED') continue;
      const row = sept.rows.find((r) => r.ref === e.rowRef)!;
      const total = e.expected.allocations.reduce((sum, a) => sum + a.amountKobo, 0);
      expect(total).toBe(row.creditKobo);
      expect(
        e.expected.allocations.every((a) => studentByRef.has(a.studentRef) && a.amountKobo > 0),
      ).toBe(true);
    }
  });

  it('never takes a student past what they owe through auto-matched credits', () => {
    const paid = new Map<string, number>();
    for (const e of auto) {
      if (e.expected.status !== 'AUTO_MATCHED') continue;
      for (const a of e.expected.allocations)
        paid.set(a.studentRef, (paid.get(a.studentRef) ?? 0) + a.amountKobo);
    }
    for (const [ref, amount] of paid)
      expect(amount).toBeLessThanOrEqual(studentByRef.get(ref)!.expectedKobo);
  });

  it('pays each sibling transfer as the exact sum of the children’s fees', () => {
    for (const e of auto) {
      if (e.expected.status !== 'AUTO_MATCHED' || e.expected.method !== 'SIBLING') continue;
      expect(e.expected.allocations.length).toBeGreaterThanOrEqual(2);
      for (const a of e.expected.allocations)
        expect(a.amountKobo).toBe(studentByRef.get(a.studentRef)!.expectedKobo);
      expect(
        new Set(e.expected.allocations.map((a) => studentByRef.get(a.studentRef)!.familyRef)).size,
      ).toBe(1);
    }
  });

  it('leaves some students with nothing paid at all', () => {
    const touched = new Set(
      sept.answerKey.flatMap((e) =>
        e.expected.status === 'AUTO_MATCHED' ? e.expected.allocations.map((a) => a.studentRef) : [],
      ),
    );
    expect(236 - touched.size).toBeGreaterThanOrEqual(10);
  });

  it('only allows the same sender + amount within a day for the deliberate duplicate', () => {
    const bySenderAmount = new Map<string, string[]>();
    for (const c of credits) {
      const sender = keyByRef.get(c.ref)!.sender;
      if (!sender) continue;
      const key = `${sender}|${c.creditKobo}`;
      bySenderAmount.set(key, [...(bySenderAmount.get(key) ?? []), c.postedAt]);
    }
    let closePairs = 0;
    for (const times of bySenderAmount.values()) {
      for (let i = 1; i < times.length; i++) {
        if (Date.parse(times[i]!) - Date.parse(times[i - 1]!) < 24 * 60 * 60 * 1000) closePairs++;
      }
    }
    expect(closePairs).toBe(1);
  });

  it('keeps non-fee words out of every credit that should auto-match', () => {
    for (const e of auto) {
      const row = sept.rows.find((r) => r.ref === e.rowRef)!;
      expect(row.remarks).not.toMatch(/UNIFORM|BOOKS|EXCURSION|PTA|TEXTBOOK|SPORTSWEAR/);
    }
  });
});

describe('the 7 tricky credits', () => {
  it('CHIDI AND ADA: siblings, exactly ₦45,000 short of their combined fees', () => {
    const { entry, row } = tricky('SIBLING_AMOUNT_MISMATCH');
    expect(row.remarks).toContain('CHIDI AND ADA');
    expect(likely(entry).map(fullName).sort()).toEqual(['Adaeze Okonkwo', 'Chidiebere Okonkwo']);
    const combined = likely(entry).reduce(
      (sum, ref) => sum + studentByRef.get(ref)!.expectedKobo,
      0,
    );
    expect(row.creditKobo).toBe(combined - 4_500_000);
  });

  it('MUMMY TOBI: paid by FOLASADE BAKARE, who is not on Tobi Akinola’s guardian list', () => {
    const { entry, row } = tricky('WEAK_IDENTITY');
    expect(row.remarks).toContain('MUMMY TOBI');
    expect(entry.sender).toBe('FOLASADE BAKARE');
    expect(likely(entry).map(fullName)).toEqual(['Oluwatobiloba Akinola']);
    const tobi = studentByRef.get(likely(entry)[0]!)!;
    expect(
      fx.guardians.filter((g) => g.familyRef === tobi.familyRef).map((g) => g.fullName),
    ).not.toContain('Folasade Bakare');
    expect(row.creditKobo).toBeLessThan(tobi.expectedKobo);
  });

  it('ADEBAYO SCHOOL FEES: surname only, shared by two families', () => {
    const { entry, row } = tricky('AMBIGUOUS_FAMILY');
    expect(row.remarks).toContain('ADEBAYO SCHOOL FEES');
    const adebayoFirstNames = fx.students
      .filter((s) => s.lastName === 'Adebayo')
      .map((s) => s.firstName.toUpperCase());
    for (const name of adebayoFirstNames) expect(row.remarks).not.toContain(name);
    expect(likely(entry).map((ref) => studentByRef.get(ref)!.lastName)).toEqual(['Adebayo']);
  });

  it('HALLMARK LOGISTICS LTD: a company with no child named', () => {
    const { entry, row } = tricky('COMPANY_PAYER_NO_CHILD');
    expect(entry.sender).toBe('HALLMARK LOGISTICS LTD');
    for (const s of fx.students) expect(row.remarks).not.toContain(s.firstName.toUpperCase());
  });

  it('CASH DEP NUR 2: a cash deposit that fits several unpaid Nursery 2 children', () => {
    const { entry, row } = tricky('CASH_DEPOSIT_CLASS_ONLY');
    expect(row.remarks).toBe('CASH DEP NUR 2');
    expect(row.channel).toBe('CASH');
    expect(row.creditKobo).toBe(17_000_000);
    expect(likely(entry).length).toBeGreaterThanOrEqual(2);
    for (const ref of likely(entry)) {
      expect(studentByRef.get(ref)!.classRef).toBe(fx.classes.find((c) => c.code === 'NUR2')!.ref);
      expect(studentByRef.get(ref)!.expectedKobo).toBe(17_000_000);
    }
  });

  it('a repeat of an earlier payment from the same sender for the same amount, 2 minutes later', () => {
    const { entry, row } = tricky('POSSIBLE_DUPLICATE');
    const original = credits.find(
      (c) =>
        c.ref !== row.ref &&
        keyByRef.get(c.ref)!.sender === entry.sender &&
        c.creditKobo === row.creditKobo,
    )!;
    expect(keyByRef.get(original.ref)!.expected.status).toBe('AUTO_MATCHED');
    expect(Date.parse(row.postedAt) - Date.parse(original.postedAt)).toBe(2 * 60 * 1000);
  });

  it('UNIFORM AND BOOKS: not school fees', () => {
    const { row } = tricky('NON_FEE_NARRATION');
    expect(row.remarks).toContain('UNIFORM AND BOOKS');
  });

  it('auto-matches the other Adebayo payments, which name the child', () => {
    const adebayoAuto = sept.answerKey.filter(
      (e) =>
        e.expected.status === 'AUTO_MATCHED' &&
        e.expected.allocations.some((a) => studentByRef.get(a.studentRef)!.lastName === 'Adebayo'),
    );
    expect(adebayoAuto.length).toBeGreaterThanOrEqual(2);
    for (const e of adebayoAuto) {
      const row = sept.rows.find((r) => r.ref === e.rowRef)!;
      const kid = studentByRef.get(
        e.expected.status === 'AUTO_MATCHED' ? e.expected.allocations[0]!.studentRef : '',
      )!;
      expect(row.remarks).toMatch(new RegExp(kid.firstName.toUpperCase().slice(0, 4)));
    }
  });
});

describe('October statement (learning demo)', () => {
  it('repeats MUMMY TOBI from FOLASADE BAKARE for exactly the rest of Tobi’s fees', () => {
    const tobiSept = tricky('WEAK_IDENTITY');
    const tobi = studentByRef.get(likely(tobiSept.entry)[0]!)!;
    const oct = fx.october.answerKey.find((e) => e.sender === 'FOLASADE BAKARE')!;
    const row = fx.october.rows.find((r) => r.ref === oct.rowRef)!;
    expect(row.remarks).toContain('MUMMY TOBI');
    expect(row.creditKobo).toBe(tobi.expectedKobo - tobiSept.row.creditKobo!);
    expect(oct.expected).toMatchObject({ status: 'AUTO_MATCHED', viaRememberedPayer: true });
  });

  it('is a small statement for October 2026', () => {
    expect(fx.october.period).toEqual({ start: '2026-10-01', end: '2026-10-31' });
    const octCredits = fx.october.rows.filter((r) => r.creditKobo !== null);
    expect(octCredits.length).toBeGreaterThanOrEqual(8);
    expect(octCredits.length).toBeLessThanOrEqual(15);
    expect(fx.october.answerKey).toHaveLength(octCredits.length);
  });
});

describe('statement files', () => {
  it('writes a GTBank-style CSV with preamble rows above the header', () => {
    const csv = statementToCsv(fx.school.name, sept);
    const lines = csv.split('\r\n');
    expect(lines[0]).toContain('GUARANTY TRUST BANK');
    const header = lines.findIndex((l) => l.startsWith('Trans. Date,'));
    expect(header).toBeGreaterThan(3);
    expect(lines[header]).toBe(
      'Trans. Date,Value. Date,Reference,Debits,Credits,Balance,Originating Branch,Remarks',
    );
    expect(lines.filter((l) => /^\d{2}-[A-Z][a-z]{2}-2026 /.test(l))).toHaveLength(
      sept.rows.length,
    );
    expect(csv).toContain('"185,000.00"');
  });

  it('writes an XLSX workbook', async () => {
    const buffer = await statementToXlsx(fx.school.name, sept);
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
  });

  it('formats amounts the way the importer will read them back', () => {
    const csv = statementToCsv(fx.school.name, sept);
    expect(csv).not.toContain('₦');
    expect(toKobo(sept.openingBalanceKobo)).toBeGreaterThan(0);
  });
});
