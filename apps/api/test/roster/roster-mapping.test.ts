import { describe, expect, it } from 'vitest';
import type { RosterMapping } from '@feewise/shared';
import {
  classMatcher,
  groupFamilies,
  readRoster,
  splitFullName,
  suggestRosterMapping,
} from '../../src/modules/roster-import/roster-mapping';

const CLASSES = [
  { id: 'c-n2', name: 'Nursery 2', code: 'NUR2', aliases: ['N2'] },
  { id: 'c-p4', name: 'Primary 4', code: 'PRI4', aliases: [] },
  { id: 'c-j1', name: 'JSS 1', code: 'JSS1', aliases: [] },
];
const FEE_ITEMS = [
  { id: '00000000-0000-4000-8000-00000000b005', name: 'Bus' },
  { id: '00000000-0000-4000-8000-00000000fee0', name: 'Feeding' },
];

// The fixture's layout (packages/fixtures cli): what a school typically sends.
const HEADER = [
  'Student ID',
  'First Name',
  'Middle Name',
  'Surname',
  'Class',
  'Family Code',
  'Parent/Guardian 1',
  'Phone 1',
  'Parent/Guardian 2',
  'Phone 2',
  'Bus',
  'Feeding',
  'Arrears',
];
const table = (rows: string[][], preamble: string[][] = []) => ({
  rows: [...preamble, HEADER, ...rows],
});

describe('suggestRosterMapping', () => {
  it('reads the usual column names, including the school’s extras', () => {
    const mapping = suggestRosterMapping(table([]), 0, FEE_ITEMS)!;
    expect(mapping).toMatchObject({
      headerRowIndex: 0,
      nameMode: 'SEPARATE',
      firstName: 1,
      middleName: 2,
      lastName: 3,
      fullName: null,
      className: 4,
      studentId: 0,
      familyCode: 5,
      guardian1Name: 6,
      guardian1Phone: 7,
      guardian2Name: 8,
      guardian2Phone: 9,
      openingBalance: 12,
    });
    expect(mapping.feeItems).toEqual([
      { feeItemId: FEE_ITEMS[0]!.id, column: 10 },
      { feeItemId: FEE_ITEMS[1]!.id, column: 11 },
    ]);
  });

  it('uses a single name column when that is all there is', () => {
    const mapping = suggestRosterMapping(
      { rows: [['S/N', 'Name of Pupil', 'Class', "Parent's Phone"]] },
      0,
      [],
    )!;
    expect(mapping).toMatchObject({
      nameMode: 'FULL',
      fullName: 1,
      className: 2,
      guardian1Phone: 3,
    });
  });

  it('gives up without a name or class column', () => {
    expect(suggestRosterMapping({ rows: [['Something', 'Else']] }, 0, [])).toBeNull();
  });
});

describe('classMatcher', () => {
  const match = classMatcher(CLASSES);
  it('matches names, codes and aliases however they are spaced or cased', () => {
    expect(match('Nursery 2')).toBe('c-n2');
    expect(match(' nursery2 ')).toBe('c-n2');
    expect(match('NUR 2')).toBe('c-n2');
    expect(match('n2')).toBe('c-n2');
    expect(match('JSS-1')).toBe('c-j1');
    expect(match('Primary 4')).toBe('c-p4');
  });
  it('does not guess', () => {
    expect(match('Primary 5')).toBeNull();
    expect(match('')).toBeNull();
  });
});

describe('splitFullName', () => {
  it('splits in the order the school writes names', () => {
    expect(splitFullName('Chioma Ada Okafor', 'FIRST_LAST')).toEqual({
      first: 'Chioma',
      middle: 'Ada',
      last: 'Okafor',
    });
    expect(splitFullName('OKAFOR Chioma Ada', 'LAST_FIRST')).toEqual({
      first: 'Chioma',
      middle: 'Ada',
      last: 'Okafor',
    });
  });
  it('treats a comma as "Surname, First names" whatever the order', () => {
    expect(splitFullName('Okafor, Chioma', 'FIRST_LAST')).toEqual({
      first: 'Chioma',
      middle: null,
      last: 'Okafor',
    });
  });
  it('needs at least two names', () => {
    expect(splitFullName('Chioma', 'FIRST_LAST')).toBeNull();
  });
});

describe('readRoster', () => {
  const mapping = suggestRosterMapping(table([]), 0, FEE_ITEMS) as RosterMapping;
  const read = (rows: string[][]) =>
    readRoster(table(rows), mapping, { classes: CLASSES, feeItems: FEE_ITEMS });

  it('reads a student with parents, extras and arrears', () => {
    const result = read([
      [
        'BFA/2021/0303',
        'chidiebere',
        '',
        'OKONKWO',
        'Primary 4',
        'BFA-F001',
        'Ikechukwu Okonkwo',
        '0800 285 7687',
        'Ngozi Okonkwo',
        '+234 800 635 7752',
        'Yes',
        'no',
        '45,000',
      ],
    ]);
    expect(result.students).toEqual([
      {
        rowNumber: 2,
        externalId: 'BFA/2021/0303',
        firstName: 'Chidiebere',
        middleName: null,
        lastName: 'Okonkwo',
        classId: 'c-p4',
        familyCode: 'BFA-F001',
        guardians: [
          { name: 'Ikechukwu Okonkwo', phone: '+2348002857687' },
          { name: 'Ngozi Okonkwo', phone: '+2348006357752' },
        ],
        openingBalanceKobo: 4_500_000,
        feeItemIds: [FEE_ITEMS[0]!.id],
      },
    ]);
    expect(result.skipped).toEqual([]);
  });

  it('skips rows it cannot place, and says why', () => {
    const result = read([
      ['', '', '', '', '', '', '', '', '', '', '', '', ''],
      ['X1', 'Ada', '', '', 'Primary 4', '', '', '', '', '', '', '', ''],
      ['X2', 'Ada', '', 'Obi', '', '', '', '', '', '', '', '', ''],
      ['X3', 'Ada', '', 'Obi', 'Primary 9', '', '', '', '', '', '', '', ''],
      ['X4', 'Ada', '', 'Obi', 'Primary 4', '', '', '', '', '', '', '', 'lots'],
      ['X5', 'Ada', '', 'Obi', 'Primary 4', '', '', '', '', '', '', '', ''],
      ['X5', 'Ade', '', 'Obi', 'Primary 4', '', '', '', '', '', '', '', ''],
    ]);
    expect(result.students.map((s) => s.externalId)).toEqual(['X5']);
    expect(result.skipped).toEqual([
      { reason: 'NO_NAME', count: 1, rowNumbers: [3] },
      { reason: 'NO_CLASS', count: 1, rowNumbers: [4] },
      { reason: 'UNKNOWN_CLASS', count: 1, rowNumbers: [5] },
      { reason: 'BAD_BALANCE', count: 1, rowNumbers: [6] },
      { reason: 'DUPLICATE_ID', count: 1, rowNumbers: [8] },
    ]);
    expect(result.unknownClasses).toEqual([{ text: 'Primary 9', rows: 1 }]);
  });

  it('keeps a student whose phone is unusable, without the number', () => {
    const result = read([
      ['X6', 'Ada', '', 'Obi', 'JSS 1', '', 'Mrs Obi', '12345', '', '', '', '', ''],
    ]);
    expect(result.students[0]!.guardians).toEqual([{ name: 'Mrs Obi', phone: null }]);
    expect(result.badPhones).toBe(1);
  });
});

describe('groupFamilies', () => {
  const student = (id: string, code: string | null, phones: string[]) => ({
    externalId: id,
    familyCode: code,
    guardians: phones.map((p) => ({ name: null, phone: p })),
  });

  it('uses family codes when the list has them', () => {
    const groups = groupFamilies(
      [student('a', 'F1', ['+1']), student('b', 'F1', ['+2']), student('c', 'F2', ['+1'])],
      { groupByPhone: true },
    );
    expect(groups).toEqual([[0, 1], [2]]);
  });

  it('otherwise joins children who share a parent’s phone, through any parent', () => {
    const groups = groupFamilies(
      [
        student('a', null, ['+1']),
        student('b', null, ['+2', '+1']),
        student('c', null, ['+2']),
        student('d', null, []),
        student('e', null, ['+9']),
      ],
      { groupByPhone: true },
    );
    expect(groups).toEqual([[0, 1, 2], [3], [4]]);
  });

  it('keeps every child apart when asked', () => {
    expect(
      groupFamilies([student('a', null, ['+1']), student('b', null, ['+1'])], {
        groupByPhone: false,
      }),
    ).toEqual([[0], [1]]);
  });
});
