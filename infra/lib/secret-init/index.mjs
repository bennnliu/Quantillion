// CloudFormation custom resource: adds a random "originVerify" value to the secret, once.
// CloudFormation itself can generate only one random value per secret (cookieSecret).
// The value never leaves Secrets Manager: it is neither returned to CloudFormation nor logged.
import { randomBytes } from 'node:crypto';
import { GetSecretValueCommand, PutSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const client = new SecretsManagerClient({});

export async function handler(event) {
  let status = 'SUCCESS';
  let reason = 'ok';
  try {
    if (event.RequestType !== 'Delete') await ensureOriginVerify(event.ResourceProperties.SecretArn);
  } catch (error) {
    // Name only: a parse error message could quote the secret.
    status = 'FAILED';
    reason = `Could not prepare the secret (${error?.name ?? 'Error'}).`;
    console.error(reason);
  }
  const response = await fetch(event.ResponseURL, {
    method: 'PUT',
    headers: { 'content-type': '' },
    body: JSON.stringify({
      Status: status,
      Reason: reason,
      PhysicalResourceId: 'quantillion-origin-verify',
      StackId: event.StackId,
      RequestId: event.RequestId,
      LogicalResourceId: event.LogicalResourceId,
    }),
  });
  if (!response.ok) throw new Error(`CloudFormation did not accept the response: ${response.status}`);
}

async function ensureOriginVerify(SecretId) {
  const { SecretString } = await client.send(new GetSecretValueCommand({ SecretId }));
  const value = JSON.parse(SecretString);
  if (value.originVerify) return;
  value.originVerify = randomBytes(32).toString('hex');
  await client.send(new PutSecretValueCommand({ SecretId, SecretString: JSON.stringify(value) }));
}
