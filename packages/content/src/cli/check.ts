// npm run content:check [-- <id> ...] [--fixtures] [--verbose]
// Without ids: all 42 prompts, conflicts.json and schedule.json. Exit code 1 when there is an error.
import { allPromptIds, checkPromptFile, checkSheetFiles } from '../check';
import { listIds } from '../load';
import { hasErrors } from '../validate';
import { parseArgs, printIssues, printReport } from './report';

const { flags, rest } = parseArgs(process.argv.slice(2));
const verbose = flags.has('verbose');
const all = rest.length === 0 && !flags.has('fixtures');
const ids = rest.length
  ? rest.map((a) => a.replace(/^.*\//, '').replace(/\.json$/, ''))
  : all
    ? allPromptIds()
    : listIds('fixtures');

const reports = ids.map((id) => checkPromptFile(id));
for (const r of reports) printReport(r, verbose);
let failed = reports.filter((r) => hasErrors(r.issues)).length;

if (all) {
  const sheets = checkSheetFiles();
  const bad = hasErrors(sheets.issues);
  console.log(
    `conflicts.json and schedule.json: ${bad ? 'FAIL' : `ok, ${sheets.conflicts.length} pairs, ${sheets.schedule.length} sheets`}`,
  );
  printIssues(sheets.issues, verbose);
  if (bad) failed++;
}
if (reports.length > 1) {
  const answers = reports.reduce((n, r) => n + (r.prompt?.answers.length ?? 0), 0);
  const warnings = reports.reduce((n, r) => n + r.issues.filter((i) => i.level === 'warn').length, 0);
  console.log(`\n${reports.length} prompts, ${answers} answers, ${warnings} warnings, ${failed} failed.`);
}
if (failed) process.exitCode = 1;
