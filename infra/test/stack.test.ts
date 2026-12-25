import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { QuantillionCiStack } from '../lib/ci-stack';
import { CONTENT_SECURITY_POLICY, headersFunctionCode } from '../lib/edge/headers';
import { QuantillionStack } from '../lib/quantillion-stack';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';

const env = { account: '111111111111', region: 'us-east-2' };
const buildRoot = mkdtempSync(path.join(tmpdir(), 'q-i1-stack-'));
const webDir = path.join(buildRoot, 'web');
const apiDir = path.join(buildRoot, 'api');
mkdirSync(path.join(webDir, 'assets'), { recursive: true });
mkdirSync(apiDir);
writeFileSync(path.join(webDir, 'index.html'), '<!doctype html>');
writeFileSync(path.join(webDir, 'assets/a-1.js'), '');
writeFileSync(path.join(apiDir, 'index.mjs'), '');

function synth(settings: Partial<Settings> = {}, placeholder = false): Template {
  const stack = new QuantillionStack(new App(), 'Quantillion', {
    env,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    builds: { webDir, apiDir, placeholder },
    version: 'test',
  });
  return Template.fromStack(stack);
}
const base = synth();
const distributionOf = (t: Template) =>
  Object.values(t.findResources('AWS::CloudFront::Distribution'))[0]!.Properties.DistributionConfig;

describe('data', () => {
  it('has a protected, recoverable, expiring on-demand table', () => {
    base.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Retain',
      Properties: {
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        BillingMode: 'PAY_PER_REQUEST',
        TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
        PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
        DeletionProtectionEnabled: true,
      },
    });
  });
  it('has a private bucket', () => {
    base.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      VersioningConfiguration: { Status: 'Enabled' },
    });
  });
});

describe('API', () => {
  it('runs on Node 24 arm64 with the documented environment', () => {
    base.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs24.x',
      Architectures: ['arm64'],
      MemorySize: 512,
      Timeout: 10,
      Handler: 'index.handler',
      Environment: {
        Variables: {
          NODE_ENV: 'production',
          Q_TABLE: Match.anyValue(),
          Q_SECRET_ARN: Match.anyValue(),
          Q_VERSION: 'test',
        },
      },
      ReservedConcurrentExecutions: Match.absent(),
    });
  });
  it('gives the API role only four table actions and read access to one secret', () => {
    const policy = Object.entries(base.findResources('AWS::IAM::Policy')).find(([id]) => id.startsWith('ApiFunction'));
    const statements = policy![1].Properties.PolicyDocument.Statement as { Action: string[]; Resource: unknown }[];
    expect(statements.flatMap((s) => s.Action).sort()).toEqual([
      'dynamodb:GetItem',
      'dynamodb:PutItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
      'secretsmanager:DescribeSecret',
      'secretsmanager:GetSecretValue',
    ]);
    expect(JSON.stringify(statements.map((s) => s.Resource))).not.toContain('"*"');
  });
  it('reserves concurrency only when asked', () => {
    synth({ reservedConcurrency: 50 }).hasResourceProperties('AWS::Lambda::Function', {
      ReservedConcurrentExecutions: 50,
    });
  });
  it('is throttled', () => {
    base.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: '$default',
      DefaultRouteSettings: { ThrottlingRateLimit: 100, ThrottlingBurstLimit: 200 },
    });
  });
  it('keeps application logs for 30 days', () => {
    base.allResourcesProperties('AWS::Logs::LogGroup', { RetentionInDays: 30 });
  });
  it('gives every function a log group that expires and leaves with the stack', () => {
    for (const t of [base, synth({ freePlan: true })]) {
      const groups = t.findResources('AWS::Logs::LogGroup');
      const functions = Object.values(t.findResources('AWS::Lambda::Function'));
      expect(functions.length).toBeGreaterThanOrEqual(4);
      for (const fn of functions) {
        const group = groups[fn.Properties.LoggingConfig?.LogGroup?.Ref];
        expect(group, fn.Properties.Handler).toMatchObject({
          DeletionPolicy: 'Delete',
          Properties: { RetentionInDays: 30 },
        });
      }
    }
  });
});

describe('CloudFront', () => {
  it('sends /api/* uncached to the API with the secret header', () => {
    const config = distributionOf(base);
    expect(config.CacheBehaviors).toHaveLength(1);
    const behaviour = config.CacheBehaviors[0];
    expect(behaviour).toMatchObject({
      PathPattern: '/api/*',
      CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad', // CachingDisabled
      OriginRequestPolicyId: 'b689b0a8-53d0-40ab-baf2-68738e2966ac', // AllViewerExceptHostHeader
      ViewerProtocolPolicy: 'https-only',
    });
    expect(behaviour.AllowedMethods).toContain('POST');
    const origin = config.Origins.find((o: { Id: string }) => o.Id === behaviour.TargetOriginId);
    const [header] = origin.OriginCustomHeaders;
    expect(header.HeaderName).toBe('x-origin-verify');
    expect(JSON.stringify(header.HeaderValue)).toMatch(/resolve:secretsmanager:.*originVerify/);
  });
  it('waits until the secret has its originVerify value', () => {
    const resource = Object.values(base.findResources('AWS::CloudFront::Distribution'))[0]!;
    expect(resource.DependsOn).toContain('OriginVerify');
  });
  it('gives the custom resource a numeric timeout, so that synth raises no validation warning', () => {
    base.hasResourceProperties('AWS::CloudFormation::CustomResource', { ServiceTimeout: 120 });
  });
  it('reads the bucket through origin access control only', () => {
    base.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    base.resourceCountIs('AWS::CloudFront::CloudFrontOriginAccessIdentity', 0);
  });
  it('sets the security headers with a policy, and has no WAF by default', () => {
    base.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: {
        SecurityHeadersConfig: {
          ContentSecurityPolicy: { ContentSecurityPolicy: CONTENT_SECURITY_POLICY, Override: true },
          StrictTransportSecurity: { AccessControlMaxAgeSec: 31_536_000, Override: true },
          ContentTypeOptions: { Override: true },
          ReferrerPolicy: { ReferrerPolicy: 'same-origin', Override: true },
        },
      },
    });
    base.resourceCountIs('AWS::WAFv2::WebACL', 0);
    expect(distributionOf(base).CustomErrorResponses).toBeUndefined();
  });
  it('caches hashed assets for a year and the page not at all, uploading the page last', () => {
    const uploads = base.findResources('Custom::CDKBucketDeployment');
    const of = (prefix: string) => Object.entries(uploads).find(([id]) => id.startsWith(prefix))!;
    const [assetsId, assets] = of('WebAssets');
    const [, page] = of('WebPage');
    expect(assets.Properties.SystemMetadata['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(page.Properties.SystemMetadata['cache-control']).toBe('no-cache');
    expect(page.Properties.DistributionPaths).toEqual(['/*']);
    expect(page.DependsOn).toContain(assetsId);
    expect([assets.Properties.Prune, page.Properties.Prune]).toEqual([false, false]);
  });
});

describe('WAF and plans', () => {
  const rateRule = (t: Template) =>
    Object.values(t.findResources('AWS::WAFv2::WebACL'))[0]!.Properties.Rules.find(
      (r: { Name: string }) => r.Name === 'ApiRateLimit',
    );
  it('enableWaf answers 429 above 300 API calls per 5 minutes', () => {
    const t = synth({ enableWaf: true });
    expect(rateRule(t)).toMatchObject({
      Action: { Block: { CustomResponse: { ResponseCode: 429 } } },
      Statement: { RateBasedStatement: { Limit: 300, EvaluationWindowSec: 300, AggregateKeyType: 'IP' } },
    });
    expect(distributionOf(t).WebACLId).toBeDefined();
    t.resourceCountIs('AWS::PricingPlanManager::Subscription', 0);
  });
  it('freePlan subscribes and uses only features that plan allows', () => {
    const t = synth({ freePlan: true });
    t.hasResourceProperties('AWS::PricingPlanManager::Subscription', {
      PlanFamily: 'CloudFront',
      PlanTier: 'FREE',
      ResourceArns: [Match.anyValue(), Match.anyValue()],
    });
    t.resourceCountIs('AWS::CloudFront::ResponseHeadersPolicy', 0);
    t.resourceCountIs('AWS::CloudFront::CachePolicy', 0);
    expect(rateRule(t).Action).toEqual({ Block: {} });
    expect(distributionOf(t).DefaultCacheBehavior.FunctionAssociations).toHaveLength(1);
  });
  it('the headers function sets every header and keeps the existing ones', () => {
    const response = vm.runInNewContext(`${headersFunctionCode()};handler(event)`, {
      event: { response: { statusCode: 200, headers: { etag: { value: 'x' } } } },
    });
    expect(response.headers['content-security-policy'].value).toBe(CONTENT_SECURITY_POLICY);
    expect(Object.keys(response.headers)).toEqual(
      expect.arrayContaining(['etag', 'strict-transport-security', 'x-content-type-options', 'referrer-policy']),
    );
  });
});

describe('domain', () => {
  it('creates a certificate and both alias records in Route 53', () => {
    const t = synth({ domainName: 'play.example.com', hostedZoneName: 'example.com', hostedZoneId: 'Z1' });
    t.hasResourceProperties('AWS::CertificateManager::Certificate', { DomainName: 'play.example.com' });
    for (const Type of ['A', 'AAAA']) {
      t.hasResourceProperties('AWS::Route53::RecordSet', { Type, Name: 'play.example.com.' });
    }
    expect(distributionOf(t).Aliases).toEqual(['play.example.com']);
    expect(distributionOf(t).ViewerCertificate.MinimumProtocolVersion).toBe('TLSv1.2_2021');
  });
  it('uses an existing certificate and still creates the records when the zone is in Route 53', () => {
    const certificateArn = 'arn:aws:acm:us-east-1:111111111111:certificate/x';
    const zone = { hostedZoneName: 'example.com', hostedZoneId: 'Z1' };
    const t = synth({ domainName: 'play.example.com', certificateArn, ...zone });
    t.resourceCountIs('AWS::CertificateManager::Certificate', 0);
    t.resourceCountIs('AWS::Route53::RecordSet', 2);
    expect(distributionOf(t).ViewerCertificate.AcmCertificateArn).toBe(certificateArn);
  });
  it('uses an existing certificate when DNS is elsewhere', () => {
    const certificateArn = 'arn:aws:acm:us-east-1:111111111111:certificate/x';
    const t = synth({ domainName: 'play.example.com', certificateArn });
    t.resourceCountIs('AWS::Route53::RecordSet', 0);
    expect(distributionOf(t).ViewerCertificate.AcmCertificateArn).toBe(certificateArn);
  });
});

describe('operations', () => {
  it('has six alarms, silent until an email address is set', () => {
    base.resourceCountIs('AWS::CloudWatch::Alarm', 6);
    base.resourceCountIs('AWS::SNS::Topic', 0);
    base.resourceCountIs('AWS::Budgets::Budget', 0);
  });
  it('sends alarms and 50/80/100% budget warnings to the address', () => {
    const t = synth({ alertEmail: 'a@example.com', monthlyBudgetUsd: 30 });
    t.allResourcesProperties('AWS::CloudWatch::Alarm', { AlarmActions: [Match.anyValue()] });
    t.hasResourceProperties('AWS::SNS::Subscription', { Protocol: 'email', Endpoint: 'a@example.com' });
    t.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: { BudgetLimit: { Amount: 30, Unit: 'USD' } },
      NotificationsWithSubscribers: [50, 80, 100].map((Threshold) =>
        Match.objectLike({ Notification: Match.objectLike({ Threshold }) }),
      ),
    });
  });
});

describe('placeholder builds', () => {
  it('add a rule that CloudFormation always rejects; real builds do not', () => {
    const rules = synth({}, true).toJSON().Rules;
    expect(rules.PlaceholderBuild.Assertions[0].Assert).toEqual({ 'Fn::Equals': ['placeholder', 'real build'] });
    expect(base.toJSON().Rules?.PlaceholderBuild).toBeUndefined();
  });
});

describe('GitHub access', () => {
  const githubSubject = 'repo:o@1/r@2:ref:refs/heads/main';
  it('trusts exactly one repository and branch, and may only use the CDK roles', () => {
    const t = Template.fromStack(new QuantillionCiStack(new App(), 'Ci', { env, githubSubject }));
    t.resourceCountIs('AWS::IAM::OIDCProvider', 1);
    t.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'QuantillionDeploy',
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': githubSubject,
              },
            },
          }),
        ],
      },
    });
    t.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: { Statement: [Match.objectLike({ Action: 'sts:AssumeRole' })] },
    });
  });
  it('can reuse an existing provider', () => {
    const existingProviderArn = `arn:aws:iam::${env.account}:oidc-provider/token.actions.githubusercontent.com`;
    const t = Template.fromStack(new QuantillionCiStack(new App(), 'Ci', { env, githubSubject, existingProviderArn }));
    t.resourceCountIs('AWS::IAM::OIDCProvider', 0);
  });
});
