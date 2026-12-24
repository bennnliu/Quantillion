// Schema-only placeholder for content authors; task C0 replaces it with the full validator.
import { readFileSync, readdirSync } from 'node:fs';
import { PromptFileSchema } from '@quantillion/shared';

const dir = new URL('../../prompts/', import.meta.url);
const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const files = ids.length ? ids.map((id) => `${id}.json`) : readdirSync(dir).filter((f) => f.endsWith('.json'));
for (const file of files) {
  const result = PromptFileSchema.safeParse(JSON.parse(readFileSync(new URL(file, dir), 'utf8')));
  console.log(result.success ? `ok (schema only) ${file}` : `FAIL ${file}\n${result.error.message}`);
  if (!result.success) process.exitCode = 1;
}
