import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript Lambda handler without types
import { handler } from '../lib/secret-init/index.mjs';

const event = {
  RequestType: 'Create',
  ResponseURL: 'https://cfn.example/response',
  StackId: 's',
  RequestId: 'r',
  LogicalResourceId: 'l',
  ResourceProperties: { SecretArn: 'arn' },
};
let stored: string;
const put = vi.fn();
const reply = vi.fn();

beforeEach(() => {
  put.mockReset();
  reply.mockReset();
  vi.spyOn(SecretsManagerClient.prototype, 'send').mockImplementation(async (command: { input: object }) => {
    if ('SecretString' in command.input) {
      stored = String(command.input.SecretString);
      put();
      return {};
    }
    return { SecretString: stored };
  });
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reply(JSON.parse(init.body));
    return { ok: true, status: 200 };
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('secret-init', () => {
  it('adds originVerify and keeps the cookie secret', async () => {
    stored = '{"cookieSecret":"abc"}';
    await handler(event);
    const value = JSON.parse(stored);
    expect(value.cookieSecret).toBe('abc');
    expect(value.originVerify).toMatch(/^[0-9a-f]{64}$/);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ Status: 'SUCCESS' }));
    expect(JSON.stringify(reply.mock.calls)).not.toContain(value.originVerify);
  });
  it('never replaces an existing value', async () => {
    stored = '{"cookieSecret":"abc","originVerify":"keep"}';
    await handler({ ...event, RequestType: 'Update' });
    expect(put).not.toHaveBeenCalled();
  });
  it('always answers CloudFormation, without quoting the secret', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stored = 'hunter2 is not JSON';
    await handler(event);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ Status: 'FAILED' }));
    expect(JSON.stringify(reply.mock.calls)).not.toContain('hunter2');
  });
  it('does nothing on delete', async () => {
    await handler({ ...event, RequestType: 'Delete' });
    expect(put).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ Status: 'SUCCESS' }));
  });
});
