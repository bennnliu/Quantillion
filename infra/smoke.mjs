// Checks a deployed site. Usage: node smoke.mjs [cdk-outputs.json]
// It creates no game, so it does not affect statistics.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = process.argv[2] ?? fileURLToPath(new URL('cdk-outputs.json', import.meta.url));
const { SiteUrl, ApiUrl } = JSON.parse(readFileSync(file, 'utf8')).Quantillion;
const headers = { 'x-quantillion': '1' };
let failed = 0;

async function check(name, run) {
  let problem;
  // DNS and the CDN can lag a little behind a finished deploy.
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      problem = await run();
    } catch (error) {
      problem = `${error.message}${error.cause ? ` (${error.cause.code ?? error.cause.message})` : ''}`;
    }
    if (!problem) break;
    if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  console.log(`${problem ? 'FAIL' : 'ok  '} ${name}${problem ? `: ${problem}` : ''}`);
  if (problem) failed += 1;
}
const get = (url) => fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
const expectStatus = (response, wanted) => (response.status === wanted ? '' : `HTTP ${response.status}, not ${wanted}`);

await check('page loads with security headers', async () => {
  const response = await get(`${SiteUrl}/`);
  if (response.status !== 200) return `HTTP ${response.status}`;
  if (!response.headers.get('content-security-policy')) return 'no content-security-policy header';
  if (!response.headers.get('strict-transport-security')) return 'no strict-transport-security header';
  return (await response.text()).includes('<script') ? '' : 'the page has no script tag';
});
await check('API is healthy and has prompts', async () => {
  const response = await get(`${SiteUrl}/api/health`);
  if (response.status !== 200) return `HTTP ${response.status}`;
  return (await response.json()).prompts > 0 ? '' : 'no prompts are loaded';
});
await check('a new visitor gets a session (database and secret work)', async () => {
  const response = await get(`${SiteUrl}/api/session`);
  if (response.status !== 200) return `HTTP ${response.status}`;
  if (!response.headers.get('set-cookie')?.includes('qid=')) return 'no session cookie';
  return response.headers.get('cache-control')?.includes('no-store') ? '' : 'the response may be cached';
});
await check('the API refuses calls that bypass CloudFront', async () =>
  expectStatus(await get(`${ApiUrl}/api/session`), 403),
);

console.log(failed ? `\n${failed} check(s) failed.` : `\nAll checks passed: ${SiteUrl}`);
process.exitCode = failed ? 1 : 0;
