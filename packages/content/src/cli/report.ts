import type { ContentIssue, PromptReport } from '../validate';

/** Lines printed per issue code before the rest is summarised. Errors are always printed in full. */
const MAX_PER_CODE = 10;

export function printIssues(issues: readonly ContentIssue[], verbose: boolean): void {
  for (const level of ['error', 'warn', 'note'] as const) {
    const shown = new Map<string, number>();
    for (const i of issues) {
      if (i.level !== level) continue;
      const n = (shown.get(i.code) ?? 0) + 1;
      shown.set(i.code, n);
      if (level === 'error' || verbose || n <= MAX_PER_CODE) {
        console.log(`  ${level === 'error' ? 'ERROR' : level} ${i.code}: ${i.message}`);
      }
    }
    if (level === 'error' || verbose) continue;
    for (const [code, n] of shown) {
      if (n > MAX_PER_CODE) console.log(`  ${level} ${code}: ${n - MAX_PER_CODE} more (use --verbose)`);
    }
  }
}

export function printReport(r: PromptReport, verbose: boolean): void {
  const errors = r.issues.filter((i) => i.level === 'error').length;
  const warnings = r.issues.filter((i) => i.level === 'warn').length;
  const verdict = errors ? `FAIL (${errors} error${errors === 1 ? '' : 's'})` : 'ok';
  const tiers = Object.entries(r.counts)
    .map(([tier, n]) => `${tier} ${n}`)
    .join(', ');
  const size = r.prompt ? `${r.prompt.answers.length} answers: ${tiers}` : 'No answers read.';
  console.log(`${r.id}: ${verdict}, ${warnings} warning${warnings === 1 ? '' : 's'}. ${size}`);
  printIssues(r.issues, verbose);
}

/** `--name value` or `--name=value`. */
export function parseArgs(argv: readonly string[], valued: readonly string[] = []) {
  const flags = new Map<string, string | true>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) {
      rest.push(arg);
      continue;
    }
    const [name = '', inline] = arg.slice(2).split('=', 2);
    if (inline !== undefined) flags.set(name, inline);
    else if (valued.includes(name)) flags.set(name, argv[++i] ?? '');
    else flags.set(name, true);
  }
  return { flags, rest };
}
