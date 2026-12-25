import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { App, Tags } from 'aws-cdk-lib';
import { findBuilds } from '../lib/builds';
import { QuantillionCiStack } from '../lib/ci-stack';
import { QuantillionStack } from '../lib/quantillion-stack';
import { parseSettings } from '../lib/settings';

const infraDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(infraDir, '..');
const app = new App();

const configFile = path.join(infraDir, 'deploy.config.json');
const settings = parseSettings(
  process.env.Q_DEPLOY_CONFIG ?? (existsSync(configFile) ? readFileSync(configFile, 'utf8') : undefined),
  (key) => app.node.tryGetContext(key),
);

// Only "npm run synth" may use stand-ins for missing builds. "npx cdk deploy" stops with an error instead.
const allowPlaceholder = process.env.npm_lifecycle_event === 'synth' || process.env.Q_ALLOW_PLACEHOLDER === '1';

// CloudFront is global. Its certificate must be in us-east-1 and is passed in by ARN when this is another Region.
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: settings.region };

const stack = new QuantillionStack(app, 'Quantillion', {
  env,
  description: 'Quantillion trivia game',
  settings,
  builds: findBuilds(repoRoot, allowPlaceholder),
  version: gitVersion(),
});
Tags.of(stack).add('app', 'quantillion');

const ci = new QuantillionCiStack(app, 'QuantillionCi', {
  env,
  description: 'GitHub Actions access for deploying Quantillion',
  githubSubject: app.node.getContext('githubSubject'),
  existingProviderArn: app.node.tryGetContext('githubProviderArn'),
});
Tags.of(ci).add('app', 'quantillion');

function gitVersion(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    return 'local';
  }
}
