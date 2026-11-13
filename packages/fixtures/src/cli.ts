import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { generateBrookfield } from './brookfield';
import { rosterToCsv } from './roster-file';
import { statementToCsv, statementToXlsx } from './statement-files';

// Writes the Brookfield statements, answer key and student list to packages/fixtures/output (git-ignored).
async function main(): Promise<void> {
  const fx = generateBrookfield();
  const out = resolve(__dirname, '..', 'output');
  mkdirSync(out, { recursive: true });

  for (const [month, statement] of [
    ['sept', fx.september],
    ['oct', fx.october],
  ] as const) {
    writeFileSync(
      join(out, `brookfield-${month}-statement.csv`),
      statementToCsv(fx.school.name, statement),
    );
    writeFileSync(
      join(out, `brookfield-${month}-statement.xlsx`),
      await statementToXlsx(fx.school.name, statement),
    );
  }
  writeFileSync(
    join(out, 'brookfield-answer-key.json'),
    JSON.stringify({ september: fx.september.answerKey, october: fx.october.answerKey }, null, 2),
  );

  writeFileSync(join(out, 'brookfield-students.csv'), rosterToCsv(fx));

  console.log(`Wrote Brookfield fixtures to ${out}`);
}

void main();
