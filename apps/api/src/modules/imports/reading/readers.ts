import ExcelJS from 'exceljs';
import Papa from 'papaparse';

// Turns an uploaded file into a plain table of text cells, from memory only (uploads never touch disk unencrypted).
// Each reader handles one file kind; a PDF reader can be added to READERS later without changing anything downstream.

export type FileKind = 'CSV' | 'XLSX' | 'XLS' | 'PDF' | 'UNKNOWN';
export type RawTable = { rows: string[][] };

export class UnsupportedFileError extends Error {
  override name = 'UnsupportedFileError';
  constructor(readonly kind: FileKind) {
    super(`Unsupported file (${kind})`);
  }
}

interface TableReader {
  kind: FileKind;
  read(buffer: Buffer): Promise<RawTable>;
}

export function detectFileKind(buffer: Buffer): FileKind {
  if (buffer.length === 0) return 'UNKNOWN';
  if (buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return 'XLSX';
  if (buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) return 'XLS';
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'PDF';
  return buffer.subarray(0, 8192).includes(0) ? 'UNKNOWN' : 'CSV';
}

const csvReader: TableReader = {
  kind: 'CSV',
  async read(buffer) {
    const text = decodeText(buffer);
    const parsed = Papa.parse<string[]>(text, {
      skipEmptyLines: false,
      delimiter: guessDelimiter(text),
    });
    return tidy(parsed.data.map((row) => row.map((cell) => String(cell))));
  },
};

/**
 * Papa's own guess trips over European-style amounts ("1.000,00" in a semicolon file). Pick the delimiter whose
 * most common field count (above 1) covers the most of the first 50 lines.
 */
function guessDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 50).join('\n');
  let best = { delimiter: ',', score: -1 };
  for (const delimiter of [',', ';', '\t', '|']) {
    const counts = Papa.parse<string[]>(sample, { delimiter, skipEmptyLines: true }).data.map(
      (row) => row.length,
    );
    const frequency = new Map<number, number>();
    for (const n of counts) if (n > 1) frequency.set(n, (frequency.get(n) ?? 0) + 1);
    const score = Math.max(0, ...frequency.values());
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

const xlsxReader: TableReader = {
  kind: 'XLSX',
  async read(buffer) {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw new UnsupportedFileError('UNKNOWN');
    }
    const sheets = workbook.worksheets;
    if (sheets.length === 0) return { rows: [] };
    const sheet = sheets.reduce((best, s) => (s.actualRowCount > best.actualRowCount ? s : best));
    const rows: string[][] = [];
    for (let r = 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= row.cellCount; c++) cells.push(cellText(row.getCell(c).value));
      rows.push(cells);
    }
    return tidy(rows);
  },
};

const READERS: TableReader[] = [csvReader, xlsxReader];

export async function readTable(buffer: Buffer): Promise<RawTable> {
  const kind = detectFileKind(buffer);
  const reader = READERS.find((r) => r.kind === kind);
  if (!reader) throw new UnsupportedFileError(kind);
  return reader.read(buffer);
}

function decodeText(buffer: Buffer): string {
  const body = buffer.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))
    ? buffer.subarray(3)
    : buffer;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    // Older Excel "CSV" exports on Windows are Windows-1252.
    return new TextDecoder('windows-1252').decode(body);
  }
}

/** Trims cells, drops trailing empty cells and trailing blank rows. Blank rows inside are kept: row numbers matter. */
function tidy(rows: string[][]): RawTable {
  const out = rows.map((row) => {
    const cells = row.map((cell) => cell.trim());
    while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
    return cells;
  });
  while (out.length > 0 && out[out.length - 1]!.length === 0) out.pop();
  return { rows: out };
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return numberText(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return wallClock(value);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  if ('formula' in value || 'sharedFormula' in value)
    return cellText((value as { result?: ExcelJS.CellValue }).result ?? null);
  if ('text' in value && typeof value.text === 'string') return value.text;
  return '';
}

// Excel stores numbers as floating point; bank amounts have at most 2 decimals, so round away float noise.
function numberText(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

// Excel dates have no time zone: the UTC fields hold the wall-clock time the bank printed.
function wallClock(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}
