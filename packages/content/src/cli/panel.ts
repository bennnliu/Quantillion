// npm run content:panel [-- <id> ...] [--verbose]
// Judges every blind-panel answer. Exit code 1 for a tier rule violation or an unreadable file; answers that
// were not accepted are listed for the editor, who decides whether they are valid.
import { join } from 'node:path';
import { buildIndex } from '@quantillion/engine';
import { TIERS } from '@quantillion/shared';
import { checkPromptFile } from '../check';
import { contentRoot, listIds, readJson } from '../load';
import { judgePanel, type PanelFile } from '../panel';
import { PROMPT_PLAN } from '../plan';
import { parseArgs } from './report';

const { flags, rest } = parseArgs(process.argv.slice(2));
const verbose = flags.has('verbose');
const fail = (message: string) => {
  console.error(message);
  process.exitCode = 1;
};

const personas = new Map<string, PanelFile>();
for (const name of listIds('panel')) {
  try {
    const raw = readJson(join(contentRoot(), 'panel', `${name}.json`));
    const ok =
      raw !== null &&
      typeof raw === 'object' &&
      Object.values(raw).every((v) => Array.isArray(v) && v.every((x) => typeof x === 'string'));
    if (ok) personas.set(name, raw as PanelFile);
    else fail(`panel/${name}.json must map prompt ids to lists of strings.`);
  } catch (e) {
    fail(`panel/${name}.json: ${(e as Error).message}`);
  }
}

if (personas.size === 0) {
  fail('No panel files in packages/content/panel.');
} else {
  console.log(`Personas: ${[...personas.keys()].join(', ')}`);
  let given = 0;
  let rejected = 0;
  let violations = 0;
  for (const id of rest.length ? rest : PROMPT_PLAN.map((p) => p.id)) {
    const { prompt } = checkPromptFile(id);
    if (!prompt) {
      fail(`\n${id}: the prompt file is missing or broken; run "npm run content:check -- ${id}".`);
      continue;
    }
    const answers = new Map<string, readonly string[]>();
    for (const [name, file] of personas) {
      if (file[id]) answers.set(name, file[id]);
      else fail(`panel/${name}.json has no answers for ${id}.`);
    }
    const report = judgePanel(buildIndex(prompt).index, answers);
    given += report.rows.length;
    rejected += report.rejected.length;
    violations += report.violations.length;
    console.log(
      `\n${id}: ${report.rows.length - report.rejected.length} of ${report.rows.length} accepted, ${report.violations.length} tier violations`,
    );
    for (const v of report.violations) {
      const why = v.rule === 'TOP5_TOO_RARE' ? 'in the first five of' : 'given by all of';
      console.log(`  TIER ${v.display} is ${TIERS[v.tier].name} but ${why} ${v.personas.join(', ')}`);
    }
    for (const r of verbose ? report.rows : report.rejected) {
      const verdict = r.answer
        ? `${r.answer.display} [${TIERS[r.answer.tier].name}]`
        : `${r.kind === 'ambiguous' ? 'ambiguous' : `NOT ACCEPTED, ${r.kind}`}${r.options.length ? `: ${r.options.join(' / ')}` : ''}`;
      console.log(`  ${r.persona} #${r.position} ${JSON.stringify(r.text)} -> ${verdict}`);
    }
  }
  console.log(
    `\n${given} answers: ${given - rejected} accepted, ${rejected} not accepted, ${violations} tier violations.`,
  );
  if (violations) process.exitCode = 1;
}
