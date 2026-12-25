import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findBuilds } from '../lib/builds';
import { DEFAULT_SETTINGS, parseSettings } from '../lib/settings';

describe('parseSettings', () => {
  it('uses the defaults without a file', () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });
  it('accepts a byte order mark, as written by Notepad and Windows PowerShell', () => {
    expect(parseSettings('\uFEFF{"alertEmail":"a@example.com"}').alertEmail).toBe('a@example.com');
  });
  it('lets command line context win and converts its text', () => {
    const context = (key: string) => ({ region: 'us-east-1', enableWaf: 'true', reservedConcurrency: '50' })[key];
    const settings = parseSettings('{"enableWaf":false,"reservedConcurrency":5}', context);
    expect(settings).toMatchObject({ enableWaf: true, reservedConcurrency: 50 });
  });
  it.each([
    ['{', /not valid JSON/],
    ['[]', /JSON object/],
    ['{"domian":"x"}', /Unknown deployment setting "domian"/],
    ['{"enableWaf":"yes"}', /true or false/],
    ['{"reservedConcurrency":-1}', /whole number/],
    ['{"alertEmail":"me"}', /email/],
    ['{"domainName":"https://example.com"}', /plain lower-case host name/],
    ['{"domainName":"play.example.com"}', /needs "certificateArn"/],
    ['{"domainName":"play.example.com","hostedZoneId":"Z1"}', /Set both/],
    ['{"region":"us-east-1","domainName":"play.other.com","hostedZoneId":"Z1","hostedZoneName":"example.com"}', /not inside/],
    ['{"domainName":"a.example.com","certificateArn":"arn:aws:acm:eu-west-1:1:certificate/x"}', /us-east-1/],
    ['{"region":"Ohio"}', /AWS Region/],
    ['{"enableWaf":true}', /need "region" us-east-1/],
    ['{"freePlan":true}', /need "region" us-east-1/],
    ['{"domainName":"play.example.com","hostedZoneId":"Z1","hostedZoneName":"example.com"}', /Only in us-east-1/],
    ['{"certificateArn":"arn:aws:acm:us-east-1:1:certificate/x"}', /need "domainName"/],
  ])('rejects %s', (json, message) => {
    expect(() => parseSettings(json)).toThrow(message);
  });
});

describe('domains', () => {
  const zone = { domainName: 'play.example.com', hostedZoneId: 'Z1', hostedZoneName: 'example.com' };
  it('lets us-east-1 create the certificate, and other Regions use an issued one', () => {
    expect(() => parseSettings(JSON.stringify({ ...zone, region: 'us-east-1' }))).not.toThrow();
    const certificateArn = 'arn:aws:acm:us-east-1:1:certificate/x';
    expect(() => parseSettings(JSON.stringify({ ...zone, certificateArn }))).not.toThrow();
  });
});

describe('findBuilds', () => {
  const root = () => mkdtempSync(path.join(tmpdir(), 'q-i1-'));
  it('stops when a build is missing, and names the files and the remedy', () => {
    expect(() => findBuilds(root(), false)).toThrow(/bundle\.json[\s\S]*npm run build/);
  });
  it('marks stand-ins as placeholders', () => {
    expect(findBuilds(root(), true).placeholder).toBe(true);
  });
  it('uses real builds when all three files exist', () => {
    const dir = root();
    for (const file of [
      'apps/web/dist/index.html',
      'apps/api/dist/lambda/index.mjs',
      'apps/api/dist/lambda/bundle.json',
    ]) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), '{}');
    }
    expect(findBuilds(dir, true)).toEqual({
      webDir: path.join(dir, 'apps/web/dist'),
      apiDir: path.join(dir, 'apps/api/dist/lambda'),
      placeholder: false,
    });
  });
});
