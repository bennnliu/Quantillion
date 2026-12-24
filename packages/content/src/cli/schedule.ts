// npm run content:schedule [-- --from <sheetNo>] [--rows <n>]
// Writes schedule.json. Sheets before --from are never touched; an existing file is only changed when --from is given.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayIdFor, sheetNoFor } from '@quantillion/shared';
import { contentRoot, readJson } from '../load';
import { generateSchedule, SCHEDULE_ROWS, validateConflicts, validateSchedule } from '../schedule';
import { hasErrors } from '../validate';
import { parseArgs, printIssues } from './report';

const { flags } = parseArgs(process.argv.slice(2), ['from', 'rows']);
const path = join(contentRoot(), 'schedule.json');
const existing = existsSync(path) ? (readJson(path) as string[][]) : [];

function run(): void {
  const conflicts = validateConflicts(readJson(join(contentRoot(), 'conflicts.json')));
  if (hasErrors(conflicts.issues)) {
    printIssues(conflicts.issues, true);
    throw new Error('Fix conflicts.json first.');
  }
  if (existing.length && !flags.has('from')) {
    throw new Error(
      'schedule.json exists. Pass --from <sheetNo>: that sheet and later ones are rewritten, earlier ones stay. Published sheets must stay.',
    );
  }
  const from = Number(flags.get('from') ?? 1);
  const rows = Number(flags.get('rows') ?? Math.max(SCHEDULE_ROWS, existing.length));
  const today = sheetNoFor(dayIdFor(Date.now()));
  if (existing.length && from <= today)
    console.warn(`Warning: sheet ${today} is today's. Rewriting it is only safe before the first release.`);

  const schedule = generateSchedule({ conflicts: conflicts.conflicts, keep: existing, from, rows });
  const { issues } = validateSchedule(schedule, conflicts.conflicts);
  if (hasErrors(issues)) {
    printIssues(issues, true);
    throw new Error('The schedule is not valid; nothing was written.');
  }
  writeFileSync(path, `[\n${schedule.map((row) => `  ${JSON.stringify(row)}`).join(',\n')}\n]\n`);
  console.log(`Wrote ${schedule.length} sheets to ${path} (sheets ${from} to ${rows} generated).`);
}

try {
  run();
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
