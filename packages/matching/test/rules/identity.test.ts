import { describe, expect, it } from 'vitest';
import { summary, world } from '../builders';

// Who is this payment for? Student ID, full name, guardian sender, and the weak signals that are never enough.

describe('student ID in the narration', () => {
  it('matches on the student ID even with no name', () => {
    const w = world()
      .student({
        id: 'kemi',
        family: 'f1',
        first: 'Oluwakemi',
        last: 'Chukwu',
        externalId: 'BFA/2019/0274',
      })
      .credit('c1', 'NIP TRANSFER FROM NWACHUKWU BAYO / SCH FEES BFA/2019/0274', 195_000);
    expect(summary(w.outcome('c1'))).toEqual({
      status: 'AUTO_MATCHED',
      method: 'DIRECT',
      flags: [],
      allocations: [['kemi', 195_000]],
    });
    expect(w.outcome('c1').reasons).toContainEqual({ code: 'STUDENT_ID', studentId: 'kemi' });
  });

  it('does not match a longer ID that merely starts the same', () => {
    const w = world()
      .student({
        id: 'kemi',
        family: 'f1',
        first: 'Oluwakemi',
        last: 'Chukwu',
        externalId: 'BFA/2019/0274',
      })
      .credit('c1', 'NIP TRANSFER FROM NWACHUKWU BAYO / SCH FEES BFA/2019/02745', 195_000);
    expect(w.outcome('c1').status).toBe('NEEDS_CONFIRMATION');
  });
});

describe('full name in the narration', () => {
  it.each([
    ['exact', 'SCHOOL FEES CHIOMA OKAFOR', 'EXACT'],
    ['surname first', 'OKAFOR CHIOMA SCH FEES', 'EXACT'],
    ['nickname', 'SCHOOL FEES CHI OKAFOR', null],
    ['typo', 'FEES CHIOMMA OKAFOR', 'CLOSE'],
  ] as const)('%s', (_label, narration, how) => {
    const w = world()
      .student({ id: 'chioma', family: 'f1', first: 'Chioma', last: 'Okafor' })
      .student({ id: 'daniel', family: 'f2', first: 'Daniel', last: 'Okafor' })
      .credit('c1', `NIP TRANSFER FROM UCHE OKAFOR / ${narration}`, 195_000);
    const o = w.outcome('c1');
    if (how === null) {
      // "CHI" alone is too short to count as Chioma: only the surname, shared by two families.
      expect(o.status).toBe('NEEDS_CONFIRMATION');
      return;
    }
    expect(summary(o)).toEqual({
      status: 'AUTO_MATCHED',
      method: 'DIRECT',
      flags: [],
      allocations: [['chioma', 195_000]],
    });
    expect(o.reasons).toContainEqual({ code: 'NAME_IN_NARRATION', studentId: 'chioma', how });
  });

  it('matches a nickname with the surname', () => {
    const w = world()
      .student({ id: 'seun', family: 'f1', first: 'Oluwaseun', last: 'Adeyemi' })
      .credit('c1', 'TRF FROM SEGUN ADEYEMI / SEUN ADEYEMI FEES', 195_000);
    expect(summary(w.outcome('c1')).allocations).toEqual([['seun', 195_000]]);
  });

  it('ignores the middle name, so a sibling’s middle name never matches', () => {
    const w = world()
      .student({ id: 'chioma', family: 'f1', first: 'Chioma', last: 'Okafor' })
      .credit('c1', 'NIP TRANSFER FROM UCHE OKAFOR / FEES FOR GRACE OKAFOR', 195_000);
    w.students[0]!.middleName = 'Grace';
    expect(w.outcome('c1').status).toBe('NEEDS_CONFIRMATION');
  });

  it('also works when a company pays and names the child', () => {
    const w = world()
      .student({ id: 'ifeoma', family: 'f1', first: 'Ifeoma', last: 'Nwosu' })
      .credit(
        'c1',
        'TRF FROM ZENITH OILFIELD SERVICES LTD / SCHOOL FEES FOR IFEOMA NWOSU',
        195_000,
      );
    expect(summary(w.outcome('c1')).status).toBe('AUTO_MATCHED');
  });
});

describe('sender is a listed guardian', () => {
  it('matches an only child from the parent’s name alone, in any order, with a title', () => {
    for (const sender of ['FUNKE ADEYEMI', 'ADEYEMI FUNKE', 'MRS FUNKE ADEYEMI']) {
      const w = world()
        .family('f1', 'Funke Adeyemi', 'Segun Adeyemi')
        .student({ id: 'ayo', family: 'f1', first: 'Ayomide', last: 'Adeyemi' })
        .credit('c1', `NIP TRANSFER FROM ${sender} / SCHOOL FEES`, 195_000);
      expect(summary(w.outcome('c1'))).toEqual({
        status: 'AUTO_MATCHED',
        method: 'DIRECT',
        flags: [],
        allocations: [['ayo', 195_000]],
      });
    }
  });

  it('uses a first name to pick the child when the parent has a different surname', () => {
    const w = world()
      .family('f1', 'Zainab Nnadi', 'Musa Danjuma')
      .student({ id: 'obinna', family: 'f1', first: 'Obinna', last: 'Danjuma' })
      .student({ id: 'aisha', family: 'f1', first: 'Aisha', last: 'Danjuma', fee: 215_000 })
      .student({ id: 'other', family: 'f2', first: 'Obinna', last: 'Eze' })
      .credit('c1', 'TRF FROM NNADI ZAINAB / OBINNA PRY2 FEES', 195_000);
    expect(summary(w.outcome('c1')).allocations).toEqual([['obinna', 195_000]]);
  });

  it('does not treat an unlisted sender as a guardian', () => {
    const w = world()
      .family('f1', 'Funke Adeyemi')
      .student({ id: 'ayo', family: 'f1', first: 'Ayomide', last: 'Adeyemi' })
      .credit('c1', 'NIP TRANSFER FROM BOLA ADEYEMI / SCHOOL FEES', 195_000);
    expect(w.outcome('c1')).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['WEAK_IDENTITY'],
      allocations: [],
    });
  });
});

describe('weak identity is never enough', () => {
  it('flags "MUMMY TOBI" from someone not on the parent list, even when the amount fits', () => {
    const w = world()
      .family('akinola', 'Adewale Akinola', 'Ronke Akinola')
      .student({
        id: 'tobi',
        family: 'akinola',
        first: 'Oluwatobiloba',
        last: 'Akinola',
        knownAs: ['Tobi'],
      })
      .credit('c1', 'NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI', 97_500);
    const o = w.outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['WEAK_IDENTITY'],
      allocations: [],
    });
    expect(o.reasons).toContainEqual({ code: 'PARENT_OF_CHILD', word: 'MUMMY', name: 'TOBI' });
    expect(o.suggestion).toMatchObject({
      action: 'APPLY',
      studentIds: ['tobi'],
      allocations: [{ studentId: 'tobi', amountKobo: 9_750_000 }],
    });
  });

  it('flags a first name alone', () => {
    const w = world()
      .student({ id: 'tolu', family: 'f1', first: 'Toluwani', last: 'Bello' })
      .credit('c1', 'SCHOOL FEES TOLU', 195_000, { sender: 'X Y' });
    expect(w.outcome('c1').flags).toEqual(['WEAK_IDENTITY']);
  });

  it('flags a surname shared by two families as ambiguous', () => {
    const w = world()
      .family('a', 'Kunle Adebayo')
      .student({
        id: 'ayomide',
        family: 'a',
        first: 'Ayomide',
        last: 'Adebayo',
        cls: 'JSS1',
        fee: 255_000,
      })
      .family('b', 'Bimpe Adebayo')
      .student({
        id: 'kehinde',
        family: 'b',
        first: 'Kehinde',
        last: 'Adebayo',
        cls: 'PRY5',
        fee: 210_000,
      })
      .student({
        id: 'taiwo',
        family: 'b',
        first: 'Taiwo',
        last: 'Adebayo',
        cls: 'PRY5',
        fee: 210_000,
      })
      .credit('c1', 'TRF FROM ADEBAYO M A / ADEBAYO SCHOOL FEES', 210_000);
    const o = w.outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['AMBIGUOUS_FAMILY'],
      allocations: [],
    });
    expect(o.reasons).toContainEqual({
      code: 'SURNAME_ONLY',
      surname: 'ADEBAYO',
      familyIds: ['a', 'b'],
    });
  });

  it('auto-matches the same families when the child is named', () => {
    const w = world()
      .family('a', 'Kunle Adebayo')
      .student({
        id: 'ayomide',
        family: 'a',
        first: 'Ayomide',
        last: 'Adebayo',
        cls: 'JSS1',
        fee: 255_000,
      })
      .family('b', 'Bimpe Adebayo')
      .student({
        id: 'kehinde',
        family: 'b',
        first: 'Kehinde',
        last: 'Adebayo',
        cls: 'PRY5',
        fee: 210_000,
      })
      .credit('c1', 'NIP TRANSFER FROM BIMPE ADEBAYO / KEHINDE ADEBAYO SCHOOL FEES PRY 5', 210_000);
    expect(summary(w.outcome('c1'))).toEqual({
      status: 'AUTO_MATCHED',
      method: 'DIRECT',
      flags: [],
      allocations: [['kehinde', 210_000]],
    });
  });

  it('flags a payment that mentions nobody we know', () => {
    const w = world()
      .student({ id: 's', family: 'f', first: 'Gift', last: 'Etim' })
      .credit('c1', 'NIP TRANSFER FROM JOHN DOE / SCHOOL FEES', 195_000);
    expect(w.outcome('c1').flags).toEqual(['NO_IDENTITY']);
  });
});

describe('class code', () => {
  it('records the class as a supporting reason', () => {
    const w = world()
      .student({ id: 'chioma', family: 'f1', first: 'Chioma', last: 'Okafor', cls: 'PRY3' })
      .credit('c1', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR PRY 3', 195_000);
    expect(w.outcome('c1').reasons).toContainEqual({ code: 'CLASS_IN_NARRATION', classId: 'PRY3' });
  });
});
