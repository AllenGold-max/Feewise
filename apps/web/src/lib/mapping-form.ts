import type { DateFormat, StatementMapping } from '@feewise/shared';

/** The mapping screen's state: every column optional until the bursar has chosen enough to import. */
export type MappingForm = {
  headerRowIndex: number;
  date: number | null;
  valueDate: number | null;
  narration: number | null;
  style: StatementMapping['amounts']['style'];
  credit: number | null;
  debit: number | null;
  amount: number | null;
  type: number | null;
  creditMarkers: string[];
  sender: number | null;
  reference: number | null;
  balance: number | null;
  dateFormat: DateFormat;
};

const DEFAULT_MARKERS = ['CR', 'C', 'CREDIT'];

export function emptyForm(headerRowIndex: number): MappingForm {
  return {
    headerRowIndex,
    date: null,
    valueDate: null,
    narration: null,
    style: 'SPLIT',
    credit: null,
    debit: null,
    amount: null,
    type: null,
    creditMarkers: DEFAULT_MARKERS,
    sender: null,
    reference: null,
    balance: null,
    dateFormat: 'DD/MM/YYYY',
  };
}

export function formFromMapping(m: StatementMapping): MappingForm {
  const a = m.amounts;
  return {
    ...emptyForm(m.headerRowIndex),
    date: m.date,
    valueDate: m.valueDate,
    narration: m.narration,
    style: a.style,
    credit: a.style === 'SPLIT' ? a.credit : null,
    debit: a.style === 'SPLIT' ? a.debit : null,
    amount: a.style === 'SPLIT' ? null : a.amount,
    type: a.style === 'TYPE' ? a.type : null,
    creditMarkers: a.style === 'TYPE' ? a.creditMarkers : DEFAULT_MARKERS,
    sender: m.sender,
    reference: m.reference,
    balance: m.balance,
    dateFormat: m.dateFormat,
  };
}

/** A mapping the API accepts, or null while required columns are still missing. */
export function mappingFromForm(f: MappingForm): StatementMapping | null {
  if (f.date === null || f.narration === null) return null;
  let amounts: StatementMapping['amounts'];
  if (f.style === 'SPLIT') {
    if (f.credit === null) return null;
    amounts = { style: 'SPLIT', credit: f.credit, debit: f.debit };
  } else if (f.style === 'SIGNED') {
    if (f.amount === null) return null;
    amounts = { style: 'SIGNED', amount: f.amount };
  } else {
    if (f.amount === null || f.type === null) return null;
    amounts = { style: 'TYPE', amount: f.amount, type: f.type, creditMarkers: f.creditMarkers };
  }
  return {
    headerRowIndex: f.headerRowIndex,
    date: f.date,
    valueDate: f.valueDate,
    narration: f.narration,
    amounts,
    sender: f.sender,
    reference: f.reference,
    balance: f.balance,
    dateFormat: f.dateFormat,
  };
}
