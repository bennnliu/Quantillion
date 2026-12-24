// npm run content:try -- <id> "<text>" ["<text>" ...]
// Shows how the game would judge each text.
import { buildIndex, matchAnswer, normalize } from '@quantillion/engine';
import { formatMoney, TIERS } from '@quantillion/shared';
import { checkPromptFile } from '../check';
import { hasErrors } from '../validate';
import { printIssues } from './report';

const [id, ...texts] = process.argv.slice(2);
if (!id || texts.length === 0) {
  console.error('Usage: npm run content:try -- <id> "<text>" ["<text>" ...]');
  process.exitCode = 1;
} else {
  const report = checkPromptFile(id);
  if (!report.prompt) {
    printIssues(report.issues, false);
    process.exitCode = 1;
  } else {
    if (hasErrors(report.issues))
      console.log(`Note: ${id} has errors; run "npm run content:check -- ${id}". Results may change.`);
    const { index } = buildIndex(report.prompt);
    const name = (answerId: string) => {
      const a = index.answers.get(answerId)!;
      return `${a.display} [${TIERS[a.tier].name}, ${formatMoney(TIERS[a.tier].profit)}]`;
    };
    for (const text of texts) {
      const m = matchAnswer(index, text, { allowFuzzy: true });
      const verdict =
        m.kind === 'exact'
          ? `ACCEPTED  ${name(m.answerId)}`
          : m.kind === 'suggest'
            ? `SUGGESTS  ${name(m.answerId)}`
            : m.kind === 'ambiguous'
              ? `AMBIGUOUS ${m.answerIds.map(name).join(' / ')}`
              : m.kind === 'close'
                ? 'CLOSE     (asks to check the spelling, names nothing)'
                : `UNKNOWN   (key "${normalize(text)}")`;
      console.log(`${JSON.stringify(text).padEnd(32)} ${verdict}`);
    }
  }
}
