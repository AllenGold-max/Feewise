import {
  expectedForEnrolment,
  toKobo,
  type E164,
  type Kobo,
  type LocalDate,
} from '@feewise/shared';
import {
  CHILD_FIRST_NAMES,
  FEMALE_ADULT_NAMES,
  isReservedFirstName,
  MALE_ADULT_NAMES,
  NICKNAMES,
  RESERVED_SURNAMES,
  SURNAMES,
} from './names';
import { createRng, type Rng } from './prng';

// Brookfield Academy: a made-up school for development, demos and the matching engine's golden test (PLAN.md §7).
// Every expected outcome in the answer key comes from how a credit was built here, never from the engine.

export const BROOKFIELD_SEED = 20260908;

// ─── Types ───────────────────────────────────────────────────────────────────

export type FixtureClass = {
  ref: string;
  name: string;
  code: string;
  aliases: string[];
  sortOrder: number;
  feeKobo: Kobo;
};
export type FixtureFeeItem = {
  ref: 'BUS' | 'FEEDING';
  name: string;
  amountKobo: Kobo;
  classRefs: string[];
};
export type FixtureFamily = { ref: string; code: string; displayName: string };
export type FixtureGuardian = {
  ref: string;
  familyRef: string;
  fullName: string;
  relationship: 'Mother' | 'Father' | 'Guardian';
  phone: E164;
};
export type FixtureStudent = {
  ref: string;
  familyRef: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  knownAs: string[];
  externalId: string;
  classRef: string;
  feeItemRefs: Array<FixtureFeeItem['ref']>;
  discount: { reason: 'SCHOLARSHIP' | 'STAFF'; percentBps: number } | null;
  openingBalanceKobo: Kobo;
  expectedKobo: Kobo;
};

export type Channel = 'TRANSFER' | 'CASH' | 'POS' | 'OTHER';
export type StatementRow = {
  ref: string;
  /** Lagos wall-clock time with offset, e.g. 2026-09-06T10:14:00+01:00 */
  postedAt: string;
  valueDate: LocalDate;
  reference: string;
  remarks: string;
  channel: Channel;
  debitKobo: Kobo | null;
  creditKobo: Kobo | null;
  balanceKobo: Kobo;
};

export type TrickyFlag =
  | 'SIBLING_AMOUNT_MISMATCH'
  | 'WEAK_IDENTITY'
  | 'AMBIGUOUS_FAMILY'
  | 'COMPANY_PAYER_NO_CHILD'
  | 'CASH_DEPOSIT_CLASS_ONLY'
  | 'POSSIBLE_DUPLICATE'
  | 'NON_FEE_NARRATION';

export type AnswerKeyEntry = {
  rowRef: string;
  category: 'DIRECT' | 'INSTALMENT' | 'SIBLING' | 'TRICKY';
  /** The payer's name as it appears in the remarks, which the importer should extract. Null when there is none. */
  sender: string | null;
  expected:
    | {
        status: 'AUTO_MATCHED';
        method: 'DIRECT' | 'INSTALMENT' | 'SIBLING';
        viaRememberedPayer: boolean;
        allocations: Array<{ studentRef: string; amountKobo: Kobo }>;
      }
    | { status: 'NEEDS_CONFIRMATION'; flag: TrickyFlag; likelyStudentRefs: string[] };
};

export type FixtureStatement = {
  period: { start: LocalDate; end: LocalDate };
  openingBalanceKobo: Kobo;
  closingBalanceKobo: Kobo;
  rows: StatementRow[];
  answerKey: AnswerKeyEntry[];
};

export type BrookfieldFixture = {
  school: { name: string; slug: string };
  term: { session: string; name: 'FIRST'; startsOn: LocalDate; endsOn: LocalDate };
  classes: FixtureClass[];
  feeItems: FixtureFeeItem[];
  families: FixtureFamily[];
  guardians: FixtureGuardian[];
  students: FixtureStudent[];
  september: FixtureStatement;
  october: FixtureStatement;
};

// ─── Constants ───────────────────────────────────────────────────────────────

const naira = (amount: number): Kobo => toKobo(amount * 100);
const STEP = 500_000; // ₦5,000: parents pay in round amounts

const CLASS_DEFS: Array<{ code: string; name: string; feeNaira: number; aliases: string[] }> = [
  {
    code: 'NUR1',
    name: 'Nursery 1',
    feeNaira: 165_000,
    aliases: ['NUR 1', 'NUR1', 'N1', 'NURSERY 1', 'NURSERY ONE'],
  },
  {
    code: 'NUR2',
    name: 'Nursery 2',
    feeNaira: 170_000,
    aliases: ['NUR 2', 'NUR2', 'N2', 'NURSERY 2', 'NURSERY TWO'],
  },
  ...[1, 2, 3, 4, 5, 6].map((k) => ({
    code: `PRY${k}`,
    name: `Primary ${k}`,
    feeNaira: [185_000, 190_000, 195_000, 200_000, 210_000, 215_000][k - 1]!,
    aliases: [`PRY ${k}`, `PRY${k}`, `PRI ${k}`, `P${k}`, `PRIMARY ${k}`, `BASIC ${k}`],
  })),
  ...[1, 2, 3].map((k) => ({
    code: `JSS${k}`,
    name: `JSS ${k}`,
    feeNaira: [245_000, 255_000, 265_000][k - 1]!,
    aliases: [`JSS ${k}`, `JSS${k}`, `JS ${k}`, `JS${k}`, `BASIC ${6 + k}`],
  })),
];
const CLASS_SIZES = [21, 22, 20, 23, 21, 22, 21, 22, 21, 22, 21]; // 236
const FEEDING_CLASS_COUNT = 8; // Nursery 1 – Primary 6

const COMPANIES_NAMING_A_CHILD = ['ZENITH OILFIELD SERVICES LTD', 'BRIGHTWAY VENTURES NIG LTD'];
const TYPO_MIN_NAME_LENGTH = 6; // short names with a typo stop looking like the name

// ─── Generator ───────────────────────────────────────────────────────────────

type Variant = 'FULL_NAME' | 'NICKNAME' | 'STUDENT_ID' | 'GUARDIAN_ONLY' | 'GUARDIAN_FIRST_NAME';
type Payer = { sender: string; variant: Variant; channel: Channel };
type DraftCredit = {
  day: number;
  time: string;
  fixed: boolean;
  skipDuplicateCheck: boolean;
  remarks: string;
  channel: Channel;
  amountKobo: Kobo;
  sender: string | null;
  category: AnswerKeyEntry['category'];
  expected: AnswerKeyEntry['expected'];
};
type DraftDebit = {
  day: number;
  time: string;
  remarks: string;
  channel: Channel;
  amountKobo: Kobo;
};

export function generateBrookfield(seed: number = BROOKFIELD_SEED): BrookfieldFixture {
  const rng = createRng(seed);

  // Classes and fee items
  const classes: FixtureClass[] = CLASS_DEFS.map((c, i) => ({
    ref: `C-${c.code}`,
    name: c.name,
    code: c.code,
    aliases: c.aliases,
    sortOrder: i + 1,
    feeKobo: naira(c.feeNaira),
  }));
  const classIndex = (code: string) => classes.findIndex((c) => c.code === code);
  const feeItems: FixtureFeeItem[] = [
    {
      ref: 'BUS',
      name: 'School bus',
      amountKobo: naira(60_000),
      classRefs: classes.map((c) => c.ref),
    },
    {
      ref: 'FEEDING',
      name: 'Feeding',
      amountKobo: naira(35_000),
      classRefs: classes.slice(0, FEEDING_CLASS_COUNT).map((c) => c.ref),
    },
  ];

  // Class places
  const places = rng.shuffle(CLASS_SIZES.flatMap((size, idx) => Array<number>(size).fill(idx)));
  const takePlace = (idx?: number): number => {
    const at = idx === undefined ? places.length - 1 : places.lastIndexOf(idx);
    if (at < 0) throw new Error('no class place left');
    return places.splice(at, 1)[0]!;
  };

  // Families and students
  const families: FixtureFamily[] = [];
  const students: Array<FixtureStudent & { classIdx: number }> = [];
  const studentNames = new Set<string>();
  const familyKids = new Map<string, string[]>();
  let externalSeq = 0;
  const externalIds = rng.shuffle(Array.from({ length: 236 }, (_, i) => i + 101));

  const addFamily = (surname: string): string => {
    const ref = `F${String(families.length + 1).padStart(3, '0')}`;
    families.push({ ref, code: `BFA-${ref}`, displayName: `${surname} family` });
    familyKids.set(ref, []);
    return ref;
  };

  const addStudent = (
    familyRef: string,
    firstName: string,
    lastName: string,
    classIdx: number,
    knownAs: string[] = [],
  ) => {
    const ref = `S${String(students.length + 1).padStart(3, '0')}`;
    const admissionYear = 2026 - classIdx + rng.int(-1, 0);
    let middleName: string | null = null;
    if (rng.chance(0.4)) {
      const candidate = rng.pick(CHILD_FIRST_NAMES);
      if (candidate !== firstName && !isReservedFirstName(candidate)) middleName = candidate;
    }
    students.push({
      ref,
      familyRef,
      firstName,
      middleName,
      lastName,
      knownAs,
      externalId: `BFA/${admissionYear}/${String(externalIds[externalSeq++]!).padStart(4, '0')}`,
      classRef: classes[classIdx]!.ref,
      classIdx,
      feeItemRefs: [],
      discount: null,
      openingBalanceKobo: toKobo(0),
      expectedKobo: toKobo(0),
    });
    studentNames.add(`${firstName} ${lastName}`);
    familyKids.get(familyRef)!.push(ref);
    return ref;
  };

  const randomChildName = (surname: string, siblings: string[]): string => {
    for (let attempt = 0; attempt < 500; attempt++) {
      const name = rng.pick(CHILD_FIRST_NAMES);
      if (
        isReservedFirstName(name) ||
        siblings.includes(name) ||
        studentNames.has(`${name} ${surname}`)
      )
        continue;
      return name;
    }
    throw new Error('ran out of child names');
  };

  const randomFamily = (size: number, places?: number[]): string => {
    const surname = rng.pick(SURNAMES.filter((s) => !RESERVED_SURNAMES.has(s)));
    const ref = addFamily(surname);
    const names: string[] = [];
    for (let i = 0; i < size; i++) {
      const first = randomChildName(surname, names);
      names.push(first);
      const knownAs = NICKNAMES[first] && rng.chance(0.5) ? [NICKNAMES[first]!] : [];
      addStudent(ref, first, surname, places?.[i] ?? takePlace(), knownAs);
    }
    return ref;
  };

  // The tricky cases' families come first, with fixed names and classes.
  const okonkwo = addFamily('Okonkwo');
  const chidi = addStudent(okonkwo, 'Chidiebere', 'Okonkwo', takePlace(classIndex('PRY4')), [
    'Chidi',
  ]);
  const ada = addStudent(okonkwo, 'Adaeze', 'Okonkwo', takePlace(classIndex('PRY2')), ['Ada']);
  const adebayoA = addFamily('Adebayo');
  const ayomide = addStudent(adebayoA, 'Ayomide', 'Adebayo', takePlace(classIndex('JSS2')));
  const adebayoB = addFamily('Adebayo');
  const kehinde = addStudent(adebayoB, 'Kehinde', 'Adebayo', takePlace(classIndex('PRY5')));
  const taiwo = addStudent(adebayoB, 'Taiwo', 'Adebayo', takePlace(classIndex('PRY5')));
  const akinola = addFamily('Akinola');
  const tobi = addStudent(akinola, 'Oluwatobiloba', 'Akinola', takePlace(classIndex('PRY3')), [
    'Tobi',
  ]);
  const nur2Unpaid = [0, 1, 2].map(
    () => familyKids.get(randomFamily(1, [takePlace(classIndex('NUR2'))]))![0]!,
  );
  const hallmarkChild = familyKids.get(randomFamily(1, [takePlace(classIndex('JSS3'))]))![0]!;

  // 25 sibling families who pay in one transfer (22 pairs + 3 trios), 3 more pairs who pay per child, then singles.
  const transferFamilies = [...Array<number>(22).fill(2), ...Array<number>(3).fill(3)].map((size) =>
    randomFamily(size),
  );
  for (let i = 0; i < 3; i++) randomFamily(2); // pairs whose parents pay per child
  while (places.length > 0) randomFamily(1);

  // Guardians (after all students, so no guardian shares a child's full name)
  const guardians: FixtureGuardian[] = [];
  const guardianNames = new Set<string>();
  const phones = new Set<string>();
  const surnameOf = (familyRef: string) =>
    students.find((s) => s.familyRef === familyRef)!.lastName;
  const newPhone = (): E164 => {
    for (;;) {
      const phone = `+234800${String(rng.int(0, 9_999_999)).padStart(7, '0')}`;
      if (!phones.has(phone)) {
        phones.add(phone);
        return phone as E164;
      }
    }
  };
  const addGuardian = (
    familyRef: string,
    fullName: string,
    relationship: FixtureGuardian['relationship'],
  ) => {
    guardianNames.add(fullName);
    const g: FixtureGuardian = {
      ref: `G${String(guardians.length + 1).padStart(3, '0')}`,
      familyRef,
      fullName,
      relationship,
      phone: newPhone(),
    };
    guardians.push(g);
    return g;
  };
  const randomAdultName = (pool: readonly string[], surname: string): string => {
    for (let attempt = 0; attempt < 500; attempt++) {
      const fullName = `${rng.pick(pool)} ${surname}`;
      if (!guardianNames.has(fullName) && !studentNames.has(fullName)) return fullName;
    }
    throw new Error('ran out of adult names');
  };
  const otherSurname = (surname: string) =>
    rng.pick(SURNAMES.filter((s) => s !== surname && !RESERVED_SURNAMES.has(s)));

  addGuardian(okonkwo, 'Ikechukwu Okonkwo', 'Father');
  addGuardian(okonkwo, 'Ngozi Okonkwo', 'Mother');
  addGuardian(adebayoA, 'Kunle Adebayo', 'Father');
  addGuardian(adebayoB, 'Bimpe Adebayo', 'Mother');
  addGuardian(akinola, 'Adewale Akinola', 'Father');
  addGuardian(akinola, 'Ronke Akinola', 'Mother');
  const fixedFamilies = new Set([okonkwo, adebayoA, adebayoB, akinola]);
  for (const family of families) {
    if (fixedFamilies.has(family.ref)) continue;
    const surname = surnameOf(family.ref);
    if (rng.chance(0.7)) {
      addGuardian(family.ref, randomAdultName(MALE_ADULT_NAMES, surname), 'Father');
      addGuardian(
        family.ref,
        randomAdultName(FEMALE_ADULT_NAMES, rng.chance(0.3) ? otherSurname(surname) : surname),
        'Mother',
      );
    } else {
      const roll = rng.next();
      if (roll < 0.6)
        addGuardian(
          family.ref,
          randomAdultName(FEMALE_ADULT_NAMES, rng.chance(0.3) ? otherSurname(surname) : surname),
          'Mother',
        );
      else if (roll < 0.9)
        addGuardian(family.ref, randomAdultName(MALE_ADULT_NAMES, surname), 'Father');
      else
        addGuardian(
          family.ref,
          randomAdultName(
            rng.chance(0.5) ? MALE_ADULT_NAMES : FEMALE_ADULT_NAMES,
            rng.chance(0.5) ? otherSurname(surname) : surname,
          ),
          'Guardian',
        );
    }
  }
  const guardiansOf = (familyRef: string) => guardians.filter((g) => g.familyRef === familyRef);

  // Fee items, discounts and arrears
  const noExtras = new Set([chidi, ada, taiwo, tobi, hallmarkChild, ...nur2Unpaid]);
  const special = new Set([...noExtras, ayomide, kehinde]);
  for (const s of students) {
    if (noExtras.has(s.ref)) continue;
    if (rng.chance(0.2)) s.feeItemRefs.push('BUS');
    if (s.classIdx < FEEDING_CLASS_COUNT && rng.chance(0.3)) s.feeItemRefs.push('FEEDING');
  }
  const eligible = rng.shuffle(students.filter((s) => !special.has(s.ref)));
  eligible.slice(0, 4).forEach((s) => (s.discount = { reason: 'SCHOLARSHIP', percentBps: 5_000 }));
  eligible.slice(4, 7).forEach((s) => (s.discount = { reason: 'STAFF', percentBps: 2_500 }));
  eligible.slice(7, 22).forEach((s) => (s.openingBalanceKobo = naira(rng.int(4, 18) * 5_000)));

  const breakdown = (s: FixtureStudent, withItems = true) =>
    expectedForEnrolment({
      classFeeKobo: classes.find((c) => c.ref === s.classRef)!.feeKobo,
      feeItemsKobo: withItems
        ? feeItems.filter((i) => s.feeItemRefs.includes(i.ref)).map((i) => i.amountKobo)
        : [],
      discounts: s.discount ? [{ kind: 'PERCENT', percentBps: s.discount.percentBps }] : [],
      openingBalanceKobo: s.openingBalanceKobo,
    });
  for (const s of students) s.expectedKobo = breakdown(s).expectedKobo;
  const byRef = new Map(students.map((s) => [s.ref, s]));
  const student = (ref: string) => byRef.get(ref)!;

  // ─── Who pays how in September ───
  const transferKids = new Set(transferFamilies.flatMap((f) => familyKids.get(f)!));
  const reservedUnpaid = new Set([chidi, ada, taiwo, tobi, hallmarkChild, ...nur2Unpaid]);
  const rest = rng.shuffle(
    students
      .map((s) => s.ref)
      .filter(
        (ref) =>
          !transferKids.has(ref) && !reservedUnpaid.has(ref) && ref !== ayomide && ref !== kehinde,
      ),
  );
  const plainUnpaid = rest.slice(0, 7);
  const instalmentKids = rest.slice(7, 47);
  const directKids = [kehinde, ayomide, ...rest.slice(47)];
  if (directKids.length !== 128)
    throw new Error(`expected 128 direct payers, got ${directKids.length}`);

  // Payer identities
  const guardianLabel = new Map<string, string>();
  const labelFor = (g: FixtureGuardian): string => {
    let label = guardianLabel.get(g.ref);
    if (!label) {
      const [first, ...last] = g.fullName.toUpperCase().split(' ');
      const roll = rng.next();
      const honorific =
        g.relationship === 'Mother' ? 'MRS' : g.relationship === 'Father' ? 'MR' : null;
      label =
        roll < 0.6
          ? `${first} ${last.join(' ')}`
          : roll < 0.85 || !honorific
            ? `${last.join(' ')} ${first}`
            : `${honorific} ${first} ${last.join(' ')}`;
      guardianLabel.set(g.ref, label);
    }
    return label;
  };
  const relatives = new Set<string>();
  const relativeLabel = (surname: string): string => {
    for (;;) {
      const name = randomAdultName(
        rng.chance(0.5) ? MALE_ADULT_NAMES : FEMALE_ADULT_NAMES,
        surname,
      );
      if (!relatives.has(name)) {
        relatives.add(name);
        guardianNames.add(name); // keep later picks unique too; not stored as a guardian
        return name.toUpperCase();
      }
    }
  };
  const nicknameIsUnique = (s: FixtureStudent): boolean => {
    const nick = NICKNAMES[s.firstName];
    if (!nick) return false;
    const clash = students.filter(
      (o) =>
        o.lastName === s.lastName &&
        (NICKNAMES[o.firstName] === nick ||
          o.firstName.toUpperCase().startsWith(nick.toUpperCase())),
    );
    return clash.length === 1;
  };
  const differentSurnameGuardian = (s: FixtureStudent) =>
    guardiansOf(s.familyRef).find((g) => !g.fullName.endsWith(` ${s.lastName}`));
  const isOnlyChild = (s: FixtureStudent) => familyKids.get(s.familyRef)!.length === 1;

  const choosePayer = (s: FixtureStudent): Payer => {
    const roll = rng.next();
    const viaGuardian = () => labelFor(rng.pick(guardiansOf(s.familyRef)));
    if (nicknameIsUnique(s) && roll < 0.35)
      return {
        sender: rng.chance(0.75) ? viaGuardian() : relativeLabel(s.lastName),
        variant: 'NICKNAME',
        channel: 'TRANSFER',
      };
    if (roll < 0.47)
      return {
        sender: rng.chance(0.75) ? viaGuardian() : relativeLabel(s.lastName),
        variant: 'STUDENT_ID',
        channel: 'TRANSFER',
      };
    if (roll < 0.67 && isOnlyChild(s))
      return { sender: viaGuardian(), variant: 'GUARDIAN_ONLY', channel: 'TRANSFER' };
    const other = differentSurnameGuardian(s);
    if (roll < 0.8 && other)
      return { sender: labelFor(other), variant: 'GUARDIAN_FIRST_NAME', channel: 'TRANSFER' };
    return {
      sender: rng.chance(0.75) ? viaGuardian() : relativeLabel(s.lastName),
      variant: 'FULL_NAME',
      channel: 'TRANSFER',
    };
  };

  const classAlias = (s: FixtureStudent) =>
    rng.pick(classes.find((c) => c.ref === s.classRef)!.aliases);
  const describe = (
    s: FixtureStudent,
    variant: Variant,
    instalment: boolean,
    firstNameOverride?: string,
  ): string => {
    const first = (firstNameOverride ?? s.firstName).toUpperCase();
    const last = s.lastName.toUpperCase();
    const part = instalment ? rng.pick([' PART PAYMENT', ' INSTALMENT', '']) : '';
    switch (variant) {
      case 'FULL_NAME':
        return (
          rng.pick([
            `SCHOOL FEES ${first} ${last}`,
            `${first} ${last} SCH FEES`,
            `1ST TERM FEES ${first} ${last} ${classAlias(s)}`,
            `FEES ${first} ${last}`,
            `${first} ${last} ${classAlias(s)}`,
          ]) + part
        );
      case 'NICKNAME': {
        const nick = NICKNAMES[s.firstName]!.toUpperCase();
        return rng.pick([`${nick} ${last} FEES`, `SCHOOL FEES ${nick} ${last}`]) + part;
      }
      case 'STUDENT_ID':
        return rng.pick([`${s.externalId} FEES`, `SCH FEES ${s.externalId}`]) + part;
      case 'GUARDIAN_ONLY':
        return instalment
          ? rng.pick(['PART PAYMENT SCHOOL FEES', 'SCHOOL FEES INSTALMENT', 'FEES PART PAYMENT'])
          : rng.pick(['SCHOOL FEES', '1ST TERM SCHOOL FEES', 'FEES', 'SCH FEES 1ST TERM']);
      case 'GUARDIAN_FIRST_NAME':
        return (
          rng.pick([`FEES ${first}`, `${first} SCHOOL FEES`, `${first} ${classAlias(s)} FEES`]) +
          part
        );
    }
  };
  const transferRemarks = (sender: string, desc: string, allowSlashStyle = true): string => {
    const style = rng.int(0, allowSlashStyle ? 2 : 1);
    return style === 0
      ? `NIP TRANSFER FROM ${sender} / ${desc}`
      : style === 1
        ? `TRF FROM ${sender} / ${desc}`
        : `NIP/${sender}/${desc}`;
  };
  const randomTime = () =>
    `${String(rng.int(7, 21)).padStart(2, '0')}:${String(rng.int(0, 59)).padStart(2, '0')}:${String(rng.int(0, 59)).padStart(2, '0')}`;
  const directDay = () => (rng.chance(0.7) ? rng.int(1, 14) : rng.int(15, 30));

  const credits: DraftCredit[] = [];
  const auto = (
    method: 'DIRECT' | 'INSTALMENT' | 'SIBLING',
    allocations: Array<{ studentRef: string; amountKobo: Kobo }>,
  ): AnswerKeyEntry['expected'] => ({
    status: 'AUTO_MATCHED',
    method,
    viaRememberedPayer: false,
    allocations,
  });

  // Sibling transfers: one payment for all the children, the exact sum of their fees
  for (const familyRef of transferFamilies) {
    const kids = familyKids.get(familyRef)!.map(student);
    const guardian = rng.pick(guardiansOf(familyRef));
    const firsts = kids.map((k) => k.firstName.toUpperCase());
    const desc = rng.pick([
      'SCHOOL FEES',
      `FEES FOR ${firsts.slice(0, -1).join(', ')} AND ${firsts[firsts.length - 1]}`,
      `${kids[0]!.lastName.toUpperCase()} KIDS SCHOOL FEES`,
      `1ST TERM FEES ${firsts.join(' ')}`,
    ]);
    const amountKobo = toKobo(kids.reduce((sum, k) => sum + k.expectedKobo, 0));
    const sender = labelFor(guardian);
    credits.push({
      day: rng.int(1, 20),
      time: randomTime(),
      fixed: false,
      skipDuplicateCheck: false,
      remarks: transferRemarks(sender, desc),
      channel: 'TRANSFER',
      amountKobo,
      sender,
      category: 'SIBLING',
      expected: auto(
        'SIBLING',
        kids.map((k) => ({ studentRef: k.ref, amountKobo: k.expectedKobo })),
      ),
    });
  }

  // Direct payments: one payment of what the student owes (a few pay the fee without the optional items)
  const directSpecial = rng.shuffle(directKids.filter((ref) => ref !== kehinde && ref !== ayomide));
  const duplicateKid = directSpecial.find(
    (ref) => isOnlyChild(student(ref)) && !reservedUnpaid.has(ref),
  )!;
  const companyKids = directSpecial.filter((ref) => ref !== duplicateKid).slice(0, 2);
  const cashKids = directSpecial.filter((ref) => ref !== duplicateKid).slice(2, 6);
  const typoKids = directSpecial
    .filter((ref) => ref !== duplicateKid && !companyKids.includes(ref) && !cashKids.includes(ref))
    .filter((ref) => student(ref).firstName.length >= TYPO_MIN_NAME_LENGTH)
    .slice(0, 3);
  const withoutItemsKids = new Set(
    directSpecial
      .filter((ref) => student(ref).feeItemRefs.length > 0 && ref !== duplicateKid)
      .slice(0, 5),
  );

  for (const ref of directKids) {
    const s = student(ref);
    const amountKobo = withoutItemsKids.has(ref)
      ? breakdown(s, false).expectedKobo
      : s.expectedKobo;
    const expected = auto('DIRECT', [{ studentRef: ref, amountKobo }]);
    const base = {
      fixed: false,
      skipDuplicateCheck: false,
      amountKobo,
      category: 'DIRECT' as const,
      expected,
    };

    if (ref === kehinde) {
      const sender = labelFor(guardiansOf(s.familyRef)[0]!);
      credits.push({
        ...base,
        day: 3,
        time: '09:41:07',
        fixed: true,
        remarks: transferRemarks(sender, 'KEHINDE ADEBAYO SCHOOL FEES PRY 5'),
        channel: 'TRANSFER',
        sender,
      });
    } else if (ref === ayomide) {
      const sender = labelFor(guardiansOf(s.familyRef)[0]!);
      credits.push({
        ...base,
        day: 5,
        time: '13:02:55',
        fixed: true,
        remarks: transferRemarks(sender, 'FEES AYOMIDE ADEBAYO JSS 2'),
        channel: 'TRANSFER',
        sender,
      });
    } else if (ref === duplicateKid) {
      const sender = labelFor(guardiansOf(s.familyRef)[0]!);
      const remarks = transferRemarks(sender, describe(s, 'GUARDIAN_ONLY', false));
      credits.push({
        ...base,
        day: 6,
        time: '10:14:00',
        fixed: true,
        remarks,
        channel: 'TRANSFER',
        sender,
      });
      credits.push({
        day: 6,
        time: '10:16:00',
        fixed: true,
        skipDuplicateCheck: true,
        remarks,
        channel: 'TRANSFER',
        amountKobo,
        sender,
        category: 'TRICKY',
        expected: {
          status: 'NEEDS_CONFIRMATION',
          flag: 'POSSIBLE_DUPLICATE',
          likelyStudentRefs: [ref],
        },
      });
    } else if (companyKids.includes(ref)) {
      const sender = COMPANIES_NAMING_A_CHILD[companyKids.indexOf(ref)]!;
      credits.push({
        ...base,
        day: directDay(),
        time: randomTime(),
        remarks: transferRemarks(
          sender,
          `SCHOOL FEES FOR ${s.firstName.toUpperCase()} ${s.lastName.toUpperCase()}`,
        ),
        channel: 'TRANSFER',
        sender,
      });
    } else if (cashKids.includes(ref)) {
      const sender = labelFor(rng.pick(guardiansOf(s.familyRef)));
      credits.push({
        ...base,
        day: directDay(),
        time: randomTime(),
        remarks: `CASH DEPOSIT BY ${sender} FOR ${s.firstName.toUpperCase()} ${s.lastName.toUpperCase()} ${classAlias(s)}`,
        channel: 'CASH',
        sender,
      });
    } else if (typoKids.includes(ref)) {
      const first = s.firstName;
      const at = Math.floor(first.length / 2);
      const typo = first.slice(0, at) + first[at] + first.slice(at); // doubled letter, e.g. Chiomma
      const sender = labelFor(rng.pick(guardiansOf(s.familyRef)));
      credits.push({
        ...base,
        day: directDay(),
        time: randomTime(),
        remarks: transferRemarks(sender, describe(s, 'FULL_NAME', false, typo)),
        channel: 'TRANSFER',
        sender,
      });
    } else {
      const payer = choosePayer(s);
      credits.push({
        ...base,
        day: directDay(),
        time: randomTime(),
        remarks: transferRemarks(
          payer.sender,
          describe(s, payer.variant, false),
          payer.variant !== 'STUDENT_ID',
        ),
        channel: payer.channel,
        sender: payer.sender,
      });
    }
  }

  // Instalments: 33 students pay twice and 7 pay three times, always leaving something still owed
  const instalmentPlans = new Map<string, { payer: Payer; amounts: Kobo[] }>();
  instalmentKids.forEach((ref, i) => {
    const s = student(ref);
    const count = i < 33 ? 2 : 3;
    const amounts = planInstalments(rng, s, count, exactAmountsFor(s, breakdown));
    const payer = choosePayer(s);
    instalmentPlans.set(ref, { payer, amounts });
    const windows =
      count === 2
        ? [
            [1, 12],
            [14, 30],
          ]
        : [
            [1, 9],
            [10, 19],
            [20, 30],
          ];
    amounts.forEach((amountKobo, k) => {
      credits.push({
        day: rng.int(windows[k]![0]!, windows[k]![1]!),
        time: randomTime(),
        fixed: false,
        skipDuplicateCheck: false,
        remarks: transferRemarks(
          payer.sender,
          describe(s, payer.variant, true),
          payer.variant !== 'STUDENT_ID',
        ),
        channel: payer.channel,
        amountKobo,
        sender: payer.sender,
        category: 'INSTALMENT',
        expected: auto('INSTALMENT', [{ studentRef: ref, amountKobo }]),
      });
    });
  });

  // The 7 tricky credits (fixed days and times)
  const tobiStudent = student(tobi);
  const tobiSeptKobo = toKobo(Math.floor(tobiStudent.expectedKobo / STEP / 2) * STEP);
  const okonkwoSender = labelFor(guardiansOf(okonkwo)[0]!);
  const uniformGuardian = guardiansOf(
    student(directSpecial[directSpecial.length - 1]!).familyRef,
  )[0]!;
  const tricky = (
    day: number,
    time: string,
    remarks: string,
    channel: Channel,
    amountKobo: Kobo,
    sender: string | null,
    flag: TrickyFlag,
    likelyStudentRefs: string[],
  ): DraftCredit => ({
    day,
    time,
    fixed: true,
    skipDuplicateCheck: false,
    remarks,
    channel,
    amountKobo,
    sender,
    category: 'TRICKY',
    expected: { status: 'NEEDS_CONFIRMATION', flag, likelyStudentRefs },
  });
  credits.push(
    tricky(
      9,
      '18:22:40',
      `NIP TRANSFER FROM ${okonkwoSender} / CHIDI AND ADA FEES`,
      'TRANSFER',
      toKobo(student(chidi).expectedKobo + student(ada).expectedKobo - naira(45_000)),
      okonkwoSender,
      'SIBLING_AMOUNT_MISMATCH',
      [chidi, ada],
    ),
    tricky(
      11,
      '07:58:13',
      'NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI',
      'TRANSFER',
      tobiSeptKobo,
      'FOLASADE BAKARE',
      'WEAK_IDENTITY',
      [tobi],
    ),
    tricky(
      16,
      '12:35:09',
      'TRF FROM ADEBAYO M A / ADEBAYO SCHOOL FEES',
      'TRANSFER',
      student(taiwo).expectedKobo,
      'ADEBAYO M A',
      'AMBIGUOUS_FAMILY',
      [taiwo],
    ),
    tricky(
      19,
      '15:47:31',
      'TRF FROM HALLMARK LOGISTICS LTD / SCHOOL FEES PAYMENT',
      'TRANSFER',
      student(hallmarkChild).expectedKobo,
      'HALLMARK LOGISTICS LTD',
      'COMPANY_PAYER_NO_CHILD',
      [hallmarkChild],
    ),
    tricky(
      22,
      '11:03:18',
      'CASH DEP NUR 2',
      'CASH',
      naira(170_000),
      null,
      'CASH_DEPOSIT_CLASS_ONLY',
      [...nur2Unpaid],
    ),
    tricky(
      24,
      '16:20:44',
      `NIP TRANSFER FROM ${labelFor(uniformGuardian)} / UNIFORM AND BOOKS`,
      'TRANSFER',
      naira(38_500),
      labelFor(uniformGuardian),
      'NON_FEE_NARRATION',
      [],
    ),
  );

  spreadOutRepeats(credits);

  const debits: DraftDebit[] = [
    ...[5, 12, 19, 26].map((day) => ({
      day,
      time: '23:15:00',
      remarks: 'SMS ALERT CHARGES',
      channel: 'OTHER' as const,
      amountKobo: toKobo(12_000),
    })),
    {
      day: 2,
      time: '10:05:12',
      remarks: 'NIP TRANSFER TO DIAMOND STATIONERS LTD / TEXTBOOKS SUPPLY',
      channel: 'TRANSFER',
      amountKobo: naira(1_245_000),
    },
    {
      day: 4,
      time: '14:30:00',
      remarks: 'IKEJA ELECTRIC PREPAID TOKEN',
      channel: 'TRANSFER',
      amountKobo: naira(350_000),
    },
    {
      day: 8,
      time: '09:12:44',
      remarks: 'DIESEL SUPPLY - TOTALENERGIES LEKKI',
      channel: 'TRANSFER',
      amountKobo: naira(890_000),
    },
    {
      day: 10,
      time: '16:45:10',
      remarks: 'POS PURCHASE - SHOPRITE LEKKI',
      channel: 'POS',
      amountKobo: naira(84_350),
    },
    {
      day: 15,
      time: '11:00:00',
      remarks: 'CHEQUE WITHDRAWAL 000123',
      channel: 'OTHER',
      amountKobo: naira(500_000),
    },
    {
      day: 17,
      time: '13:20:31',
      remarks: 'NIP TRANSFER TO CLEANRITE SERVICES LTD / SEPT CLEANING',
      channel: 'TRANSFER',
      amountKobo: naira(420_000),
    },
    {
      day: 22,
      time: '10:40:05',
      remarks: 'NIP TRANSFER TO LAGOS WATER CORP / WATER BILL',
      channel: 'TRANSFER',
      amountKobo: naira(65_000),
    },
    {
      day: 25,
      time: '12:00:00',
      remarks: 'NIP TRANSFER TO SECUREGUARD NIG LTD / SECURITY SEPT',
      channel: 'TRANSFER',
      amountKobo: naira(600_000),
    },
    {
      day: 28,
      time: '15:00:00',
      remarks: 'SALARY PAYMENT BATCH SEP 2026',
      channel: 'TRANSFER',
      amountKobo: naira(9_850_000),
    },
    {
      day: 30,
      time: '23:30:00',
      remarks: 'COT CHARGES',
      channel: 'OTHER',
      amountKobo: toKobo(187_500),
    },
    {
      day: 30,
      time: '23:31:00',
      remarks: 'VAT ON COT CHARGES',
      channel: 'OTHER',
      amountKobo: toKobo(14_063),
    },
  ];

  const september = buildStatement(rng, '2026-09', 30, toKobo(421_530_025), credits, debits);

  // ─── October: the learning demo, plus some balances and late payers ───
  const octCredits: DraftCredit[] = [];
  octCredits.push({
    day: 6,
    time: '08:12:30',
    fixed: true,
    skipDuplicateCheck: false,
    remarks: 'NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI',
    channel: 'TRANSFER',
    amountKobo: toKobo(tobiStudent.expectedKobo - tobiSeptKobo),
    sender: 'FOLASADE BAKARE',
    category: 'INSTALMENT',
    expected: {
      status: 'AUTO_MATCHED',
      method: 'INSTALMENT',
      viaRememberedPayer: true,
      allocations: [
        { studentRef: tobi, amountKobo: toKobo(tobiStudent.expectedKobo - tobiSeptKobo) },
      ],
    },
  });
  for (const ref of instalmentKids.slice(0, 8)) {
    const s = student(ref);
    const plan = instalmentPlans.get(ref)!;
    const remaining = toKobo(s.expectedKobo - plan.amounts.reduce((a, b) => a + b, 0));
    octCredits.push({
      day: rng.int(1, 25),
      time: randomTime(),
      fixed: false,
      skipDuplicateCheck: false,
      remarks: transferRemarks(
        plan.payer.sender,
        describe(s, plan.payer.variant, false),
        plan.payer.variant !== 'STUDENT_ID',
      ),
      channel: plan.payer.channel,
      amountKobo: remaining,
      sender: plan.payer.sender,
      category: 'INSTALMENT',
      expected: auto('INSTALMENT', [{ studentRef: ref, amountKobo: remaining }]),
    });
  }
  for (const ref of plainUnpaid.slice(0, 2)) {
    const s = student(ref);
    const payer = choosePayer(s);
    octCredits.push({
      day: rng.int(1, 25),
      time: randomTime(),
      fixed: false,
      skipDuplicateCheck: false,
      remarks: transferRemarks(
        payer.sender,
        describe(s, payer.variant, false),
        payer.variant !== 'STUDENT_ID',
      ),
      channel: payer.channel,
      amountKobo: s.expectedKobo,
      sender: payer.sender,
      category: 'DIRECT',
      expected: auto('DIRECT', [{ studentRef: ref, amountKobo: s.expectedKobo }]),
    });
  }
  spreadOutRepeats(octCredits);
  const october = buildStatement(rng, '2026-10', 31, september.closingBalanceKobo, octCredits, [
    {
      day: 3,
      time: '23:15:00',
      remarks: 'SMS ALERT CHARGES',
      channel: 'OTHER',
      amountKobo: toKobo(12_000),
    },
    {
      day: 28,
      time: '15:00:00',
      remarks: 'SALARY PAYMENT BATCH OCT 2026',
      channel: 'TRANSFER',
      amountKobo: naira(9_850_000),
    },
    {
      day: 31,
      time: '23:30:00',
      remarks: 'COT CHARGES',
      channel: 'OTHER',
      amountKobo: toKobo(42_000),
    },
  ]);

  return {
    school: { name: 'Brookfield Academy', slug: 'brookfield-academy' },
    term: {
      session: '2026/2027',
      name: 'FIRST',
      startsOn: '2026-09-08' as LocalDate,
      endsOn: '2026-12-18' as LocalDate,
    },
    classes,
    feeItems,
    families,
    guardians,
    students: students.map(({ classIdx: _classIdx, ...s }) => s),
    september,
    october,
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Amounts that would read as "paid in full" for this student, which instalments must avoid. */
function exactAmountsFor(
  s: FixtureStudent,
  breakdown: (s: FixtureStudent, withItems?: boolean) => { expectedKobo: Kobo; classFeeKobo: Kobo },
): Set<number> {
  const withItems = breakdown(s, true);
  const without = breakdown(s, false);
  return new Set([withItems.expectedKobo, without.expectedKobo, withItems.classFeeKobo]);
}

/** Splits part of what a student owes into `count` round amounts (₦5,000 steps, at least ₦10,000 each). */
function planInstalments(rng: Rng, s: FixtureStudent, count: number, avoid: Set<number>): Kobo[] {
  const maxSteps = Math.floor((s.expectedKobo - 1) / STEP);
  for (let attempt = 0; attempt < 200; attempt++) {
    const totalSteps = rng.int(Math.ceil(maxSteps * 0.5), Math.floor(maxSteps * 0.9));
    const parts: number[] = [];
    let left = totalSteps;
    for (let k = 0; k < count - 1; k++) {
      const minRest = 2 * (count - 1 - k);
      const share =
        k === 0
          ? rng.int(Math.ceil(left * 0.4), Math.floor(left * 0.65))
          : rng.int(2, Math.max(2, left - minRest));
      const steps = Math.max(2, Math.min(share, left - minRest));
      parts.push(steps);
      left -= steps;
    }
    parts.push(left);
    if (parts.some((p) => p < 2)) continue;
    const amounts = parts.map((p) => toKobo(p * STEP));
    if (amounts.some((a) => avoid.has(a))) continue;
    if (amounts.reduce((a, b) => a + b, 0) >= s.expectedKobo) continue;
    return amounts;
  }
  throw new Error(`could not plan instalments for ${s.ref}`);
}

/** Moves credits so the same sender never sends the same amount twice within a day (except the deliberate duplicate). */
function spreadOutRepeats(credits: DraftCredit[]): void {
  const minutes = (c: DraftCredit) =>
    c.day * 1440 + Number(c.time.slice(0, 2)) * 60 + Number(c.time.slice(3, 5));
  for (let pass = 0; pass < 50; pass++) {
    let moved = false;
    const groups = new Map<string, DraftCredit[]>();
    for (const c of credits) {
      if (!c.sender || c.skipDuplicateCheck) continue;
      const key = `${c.sender}|${c.amountKobo}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    for (const group of groups.values()) {
      group.sort((a, b) => minutes(a) - minutes(b));
      for (let i = 1; i < group.length; i++) {
        const [earlier, later] = [group[i - 1]!, group[i]!];
        if (minutes(later) - minutes(earlier) >= 1440) continue;
        const movable = later.fixed ? earlier : later;
        const anchor = movable === later ? earlier : later;
        movable.day = anchor.day <= 27 ? anchor.day + 2 : anchor.day - 2;
        moved = true;
      }
    }
    if (!moved) return;
  }
  throw new Error('could not spread out repeated payments');
}

function buildStatement(
  rng: Rng,
  month: '2026-09' | '2026-10',
  daysInMonth: number,
  openingBalanceKobo: Kobo,
  credits: DraftCredit[],
  debits: DraftDebit[],
): FixtureStatement {
  type Entry = { postedAt: string; draft: DraftCredit | null; debit: DraftDebit | null };
  const at = (day: number, time: string) =>
    `${month}-${String(day).padStart(2, '0')}T${time}+01:00`;
  const entries: Entry[] = [
    ...credits.map((draft) => ({ postedAt: at(draft.day, draft.time), draft, debit: null })),
    ...debits.map((debit) => ({ postedAt: at(debit.day, debit.time), draft: null, debit })),
  ].sort((a, b) => (a.postedAt < b.postedAt ? -1 : a.postedAt > b.postedAt ? 1 : 0));

  const rows: StatementRow[] = [];
  const answerKey: AnswerKeyEntry[] = [];
  let balance: number = openingBalanceKobo;
  const prefix = month === '2026-09' ? 'SEP' : 'OCT';
  entries.forEach((entry, i) => {
    const ref = `${prefix}-${String(i + 1).padStart(4, '0')}`;
    const valueDate = entry.postedAt.slice(0, 10) as LocalDate;
    const ymd = valueDate.slice(2).replace(/-/g, '');
    if (entry.draft) {
      const d = entry.draft;
      balance += d.amountKobo;
      const reference =
        d.channel === 'CASH'
          ? `CSH${ymd}${rng.int(100_000, 999_999)}`
          : `NIP${ymd}${rng.int(100_000_000, 999_999_999)}`;
      rows.push({
        ref,
        postedAt: entry.postedAt,
        valueDate,
        reference,
        remarks: d.remarks,
        channel: d.channel,
        debitKobo: null,
        creditKobo: d.amountKobo,
        balanceKobo: toKobo(balance),
      });
      answerKey.push({ rowRef: ref, category: d.category, sender: d.sender, expected: d.expected });
    } else {
      const d = entry.debit!;
      balance -= d.amountKobo;
      if (balance < 0) throw new Error('statement balance went negative');
      rows.push({
        ref,
        postedAt: entry.postedAt,
        valueDate,
        reference: `DR${ymd}${rng.int(100_000, 999_999)}`,
        remarks: d.remarks,
        channel: d.channel,
        debitKobo: d.amountKobo,
        creditKobo: null,
        balanceKobo: toKobo(balance),
      });
    }
  });

  return {
    period: { start: `${month}-01` as LocalDate, end: `${month}-${daysInMonth}` as LocalDate },
    openingBalanceKobo,
    closingBalanceKobo: toKobo(balance),
    rows,
    answerKey,
  };
}
