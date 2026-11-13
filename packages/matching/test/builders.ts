import { asLocalDate, toKobo, type Kobo } from '@feewise/shared';
import { DEFAULT_NON_FEE_WORDS, readNarration, reconcile } from '../src';
import type {
  EngineAlias,
  EngineClass,
  EngineCredit,
  EngineFamily,
  EngineStudent,
  Outcome,
  ReconcileInput,
} from '../src/types';

// Small hand-built worlds for rule tests (CLAUDE.md: not the full fixture).

export const naira = (amount: number): Kobo => toKobo(Math.round(amount * 100));

type StudentOptions = {
  id: string;
  family: string;
  first: string;
  last: string;
  cls?: string;
  /** Naira owed this term, including extras. */
  fee?: number;
  extras?: number;
  paid?: number;
  externalId?: string;
  knownAs?: string[];
};

type CreditOptions = {
  /** Lagos wall-clock time, e.g. "2026-09-06T10:14:00". Default: a new day for each credit. */
  at?: string;
  noTime?: boolean;
  /** Override the sender the importer would extract from the narration. */
  sender?: string | null;
};

export class World {
  readonly classes: EngineClass[] = [
    { id: 'NUR2', name: 'Nursery 2', code: 'NUR2', aliases: ['NUR 2', 'NUR2', 'N2', 'NURSERY 2'] },
    { id: 'PRY3', name: 'Primary 3', code: 'PRY3', aliases: ['PRY 3', 'PRY3', 'P3', 'PRIMARY 3'] },
    { id: 'PRY5', name: 'Primary 5', code: 'PRY5', aliases: ['PRY 5', 'PRY5', 'P5', 'PRIMARY 5'] },
    { id: 'JSS1', name: 'JSS 1', code: 'JSS1', aliases: ['JSS 1', 'JSS1', 'JS1', 'BASIC 7'] },
  ];
  readonly families: EngineFamily[] = [];
  readonly students: EngineStudent[] = [];
  readonly credits: EngineCredit[] = [];
  readonly earlier: EngineCredit[] = [];
  readonly aliases: EngineAlias[] = [];
  settings = {
    schoolName: 'Brookfield Academy',
    nonFeeWords: [...DEFAULT_NON_FEE_WORDS],
    duplicateWindowMinutes: 10,
    minInstalmentKobo: naira(5_000),
  };

  family(id: string, ...guardianNames: string[]): this {
    this.families.push({ id, guardianNames });
    return this;
  }

  student(o: StudentOptions): this {
    if (!this.families.some((f) => f.id === o.family)) this.family(o.family);
    this.students.push({
      id: o.id,
      familyId: o.family,
      classId: o.cls ?? 'PRY3',
      firstName: o.first,
      middleName: null,
      lastName: o.last,
      knownAs: o.knownAs ?? [],
      externalId: o.externalId ?? null,
      expectedKobo: naira(o.fee ?? 195_000),
      extrasKobo: naira(o.extras ?? 0),
      paidKobo: naira(o.paid ?? 0),
    });
    return this;
  }

  credit(id: string, narration: string, amount: number, options: CreditOptions = {}): this {
    this.credits.push(makeCredit(id, narration, amount, options, this.credits.length));
    return this;
  }

  earlierCredit(id: string, narration: string, amount: number, options: CreditOptions = {}): this {
    this.earlier.push(makeCredit(id, narration, amount, options, 0));
    return this;
  }

  remember(
    kind: EngineAlias['kind'],
    text: string,
    familyId: string,
    studentId: string | null = null,
  ): this {
    this.aliases.push({ kind, text, familyId, studentId });
    return this;
  }

  input(): ReconcileInput {
    return {
      classes: this.classes,
      families: this.families,
      students: this.students,
      aliases: this.aliases,
      credits: this.credits,
      earlierCredits: this.earlier,
      settings: this.settings,
    };
  }

  run(): Outcome[] {
    return reconcile(this.input()).outcomes;
  }

  outcome(id: string): Outcome {
    const found = this.run().find((o) => o.creditId === id);
    if (!found) throw new Error(`no outcome for ${id}`);
    return found;
  }
}

export const world = () => new World();

function makeCredit(
  id: string,
  narration: string,
  amount: number,
  o: CreditOptions,
  index: number,
): EngineCredit {
  const at = o.at ?? `2026-09-${String(1 + (index % 28)).padStart(2, '0')}T10:00:00`;
  return {
    id,
    postedAt: o.noTime ? null : new Date(`${at}+01:00`).toISOString(),
    valueDate: asLocalDate(at.slice(0, 10)),
    amountKobo: naira(amount),
    narration,
    senderName: o.sender === undefined ? readNarration(narration).sender : o.sender,
  };
}

/** Shorthand for the parts of an outcome most tests check. */
export const summary = (o: Outcome) => ({
  status: o.status,
  method: o.method,
  flags: o.flags,
  allocations: o.allocations.map((a) => [a.studentId, a.amountKobo / 100]),
});
