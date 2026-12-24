// npm run content:build [-- --out <file>]
// Writes dist/bundle.json from all prompts, conflicts.json and schedule.json. Fails on any content error.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { makeBundle } from '../bundle';
import { allPromptIds, checkPromptFile, checkSheetFiles } from '../check';
import { contentRoot } from '../load';
import { hasErrors } from '../validate';
import { parseArgs, printIssues } from './report';

const { flags } = parseArgs(process.argv.slice(2), ['out']);
const out = flags.get('out');
const path = typeof out === 'string' && out ? resolve(out) : join(contentRoot(), 'dist', 'bundle.json');

const reports = allPromptIds().map((id) => checkPromptFile(id));
const sheets = checkSheetFiles();
const failed = [...reports, { id: 'conflicts.json and schedule.json', issues: sheets.issues }].filter((r) =>
  hasErrors(r.issues),
);
if (failed.length) {
  for (const r of failed) {
    console.error(`${r.id}: FAIL`);
    printIssues(
      r.issues.filter((i) => i.level === 'error'),
      true,
    );
  }
  console.error(`\nNo bundle written: ${failed.length} item(s) have errors.`);
  process.exitCode = 1;
} else {
  const prompts = reports.flatMap((r) => r.prompt ?? []);
  const bundle = makeBundle(prompts, sheets.schedule, sheets.conflicts);
  const json = JSON.stringify(bundle);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, json);
  const answers = prompts.reduce((n, p) => n + p.answers.length, 0);
  console.log(
    `Wrote ${path}: version ${bundle.version}, ${prompts.length} prompts, ${answers} answers, ${Math.round(json.length / 1024)} KB.`,
  );
}
