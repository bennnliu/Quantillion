import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Annotations,
  CfnOutput,
  type CfnResource,
  CfnRule,
  CustomResource,
  Duration,
  Fn,
  RemovalPolicy,
  Stack,
  type StackProps,
} from 'aws-cdk-lib';
import { HttpApi, HttpMethod, HttpStage } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { CfnBudget } from 'aws-cdk-lib/aws-budgets';
import { Certificate, CertificateValidation, type ICertificate } from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { HttpOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { CfnSubscription } from 'aws-cdk-lib/aws-pricingplanmanager';
import { AaaaRecord, ARecord, HostedZone, type IHostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import { BlockPublicAccess, Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import { BucketDeployment, CacheControl, Source } from 'aws-cdk-lib/aws-s3-deployment';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions';
import { CfnWebACL } from 'aws-cdk-lib/aws-wafv2';
import type { Construct } from 'constructs';
import type { Builds } from './builds';
import { CONTENT_SECURITY_POLICY, HSTS_SECONDS, headersFunctionCode } from './edge/headers';
import type { Settings } from './settings';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

export interface QuantillionStackProps extends StackProps {
  settings: Settings;
  builds: Builds;
  /** Shown by GET /api/health. */
  version: string;
}

export class QuantillionStack extends Stack {
  constructor(scope: Construct, id: string, props: QuantillionStackProps) {
    super(scope, id, props);
    const { settings, builds } = props;
    if (builds.placeholder) this.refuseToDeploy();

    /* ---------- Data ---------- */

    const table = new Table(this, 'Table', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      // No timeToLiveAttribute: games are kept for good. Items still carry a `ttl`, so turning it on would delete old games.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // Do not change generateSecretString after the first deploy: CloudFormation would replace the secret's value.
    const secret = new Secret(this, 'Secret', {
      description: 'Quantillion: cookie signing key and CloudFront origin check',
      generateSecretString: {
        secretStringTemplate: '{}',
        generateStringKey: 'cookieSecret',
        passwordLength: 64,
        excludePunctuation: true,
      },
    });
    const originVerify = this.createOriginVerify(secret);

    /* ---------- API ---------- */

    const apiFunction = new lambda.Function(this, 'ApiFunction', {
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(10),
      handler: 'index.handler',
      code: lambda.Code.fromAsset(builds.apiDir),
      reservedConcurrentExecutions: settings.reservedConcurrency || undefined,
      environment: {
        NODE_ENV: 'production',
        Q_TABLE: table.tableName,
        Q_SECRET_ARN: secret.secretArn,
        Q_VERSION: props.version,
      },
      logGroup: new LogGroup(this, 'ApiLogs', {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });
    // Exactly the calls apps/api/src/store/dynamo.ts makes.
    table.grant(apiFunction, 'dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:Query');
    secret.grantRead(apiFunction);
    apiFunction.node.addDependency(originVerify);

    const api = new HttpApi(this, 'HttpApi', { createDefaultStage: false });
    api.addRoutes({
      path: '/api/{proxy+}',
      methods: [HttpMethod.ANY],
      integration: new HttpLambdaIntegration('ApiIntegration', apiFunction),
    });
    new HttpStage(this, 'DefaultStage', {
      httpApi: api,
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: 100, burstLimit: 200 },
    });

    /* ---------- Web ---------- */

    // Everything in this bucket is rebuilt by a deploy, so it goes away with the stack.
    const webBucket = new Bucket(this, 'WebBucket', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      lifecycleRules: [
        { noncurrentVersionExpiration: Duration.days(30), abortIncompleteMultipartUploadAfter: Duration.days(1) },
      ],
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    this.expireAutoDeleteLogs();

    const webAcl = settings.enableWaf || settings.freePlan ? this.createWebAcl(settings.freePlan) : undefined;
    const domain = this.resolveDomain(settings);

    const headers = settings.freePlan ? this.headersByFunction() : this.headersByPolicy();
    // No custom error responses: CloudFront applies them to every behaviour, so they would rewrite the API's 403 and 404.
    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: 'Quantillion',
      defaultRootObject: 'index.html',
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      // Without a custom certificate CloudFront fixes this itself.
      minimumProtocolVersion: domain && cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      webAclId: webAcl?.attrArn,
      domainNames: domain && [settings.domainName],
      certificate: domain?.certificate,
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(webBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        ...headers.web,
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new HttpOrigin(Fn.select(2, Fn.split('/', api.apiEndpoint)), {
            // Overwrites any value a browser sends. The API refuses requests without it.
            customHeaders: { 'x-origin-verify': secret.secretValueFromJson('originVerify').unsafeUnwrap() },
            readTimeout: Duration.seconds(15),
          }),
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          ...headers.api,
        },
      },
    });
    distribution.node.addDependency(originVerify);

    if (domain?.zone) {
      const target = RecordTarget.fromAlias(new CloudFrontTarget(distribution));
      new ARecord(this, 'AliasA', { zone: domain.zone, recordName: `${settings.domainName}.`, target });
      new AaaaRecord(this, 'AliasAaaa', { zone: domain.zone, recordName: `${settings.domainName}.`, target });
    }

    if (settings.freePlan && webAcl) {
      new CfnSubscription(this, 'FreePlan', {
        planFamily: 'CloudFront',
        planTier: 'FREE',
        resourceArns: [distribution.distributionArn, webAcl.attrArn],
      });
    }

    this.deployWeb(webBucket, distribution, builds.webDir, apiFunction);

    /* ---------- Operations ---------- */

    const topic = settings.alertEmail ? new Topic(this, 'Alerts') : undefined;
    topic?.addSubscription(new EmailSubscription(settings.alertEmail));
    this.createMonitoring({ apiFunction, api, table, topic });
    if (settings.alertEmail) this.createBudget(settings);

    new CfnOutput(this, 'SiteUrl', {
      value: `https://${domain ? settings.domainName : distribution.distributionDomainName}`,
    });
    new CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint, description: 'Must answer 403 when called directly' });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new CfnOutput(this, 'DistributionDomain', { value: distribution.distributionDomainName });
    new CfnOutput(this, 'TableName', { value: table.tableName });
    new CfnOutput(this, 'ApiFunctionName', { value: apiFunction.functionName });
    new CfnOutput(this, 'ApiLogGroup', { value: apiFunction.logGroup.logGroupName });
    new CfnOutput(this, 'SecretName', { value: secret.secretName });
  }

  /** A template built from stand-in files must not reach an account, even through `cdk deploy --app cdk.out`. */
  private refuseToDeploy(): void {
    const message = 'PLACEHOLDER BUILD: run "npm run build" in the repository root, then deploy again.';
    Annotations.of(this).addWarningV2('quantillion:placeholder', message);
    new CfnRule(this, 'PlaceholderBuild', {
      assertions: [{ assert: Fn.conditionEquals('placeholder', 'real build'), assertDescription: message }],
    });
  }

  /**
   * CDK creates the function behind autoDeleteObjects without a log group, and Lambda would then make one that never
   * expires and outlives the stack. The function refers to this group, so it is deleted after the function.
   */
  private expireAutoDeleteLogs(): void {
    const handler = this.node
      .findChild('Custom::S3AutoDeleteObjectsCustomResourceProvider')
      .node.findChild('Handler') as CfnResource;
    const logGroup = new LogGroup(this, 'AutoDeleteLogs', {
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    handler.addPropertyOverride('LoggingConfig.LogGroup', logGroup.logGroupName);
  }

  private createOriginVerify(secret: Secret): CustomResource {
    const handler = new lambda.Function(this, 'SecretInit', {
      description: 'Adds originVerify to the Quantillion secret during deployment',
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      timeout: Duration.seconds(30),
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(LIB_DIR, 'secret-init')),
      logGroup: new LogGroup(this, 'SecretInitLogs', {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });
    secret.grantRead(handler);
    secret.grantWrite(handler);
    const resource = new CustomResource(this, 'OriginVerify', {
      serviceToken: handler.functionArn,
      serviceTimeout: Duration.minutes(2),
      properties: { SecretArn: secret.secretArn },
    });
    // CDK writes this number as a string, which CloudFormation validation warns about on every synth.
    (resource.node.defaultChild as CfnResource).addPropertyOverride('ServiceTimeout', 120);
    // The role's policy is a separate resource; without this the function could run before it may read the secret.
    resource.node.addDependency(handler);
    return resource;
  }

  private resolveDomain(settings: Settings): { certificate: ICertificate; zone?: IHostedZone } | undefined {
    if (!settings.domainName) return undefined;
    const zone = settings.hostedZoneId
      ? HostedZone.fromHostedZoneAttributes(this, 'Zone', {
          hostedZoneId: settings.hostedZoneId,
          zoneName: settings.hostedZoneName,
        })
      : undefined;
    if (settings.certificateArn) {
      return { certificate: Certificate.fromCertificateArn(this, 'Certificate', settings.certificateArn), zone };
    }
    const certificate = new Certificate(this, 'Certificate', {
      domainName: settings.domainName,
      validation: CertificateValidation.fromDns(zone),
    });
    return { certificate, zone };
  }

  private headersByPolicy(): BehaviourHeaders {
    const responseHeadersPolicy = new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeaders', {
      securityHeadersBehavior: {
        contentSecurityPolicy: { contentSecurityPolicy: CONTENT_SECURITY_POLICY, override: true },
        strictTransportSecurity: { accessControlMaxAge: Duration.seconds(HSTS_SECONDS), override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.SAME_ORIGIN, override: true },
      },
    });
    return { web: { responseHeadersPolicy }, api: { responseHeadersPolicy } };
  }

  /** The Free and Pro flat-rate plans allow only AWS managed response headers policies, but do allow functions. */
  private headersByFunction(): BehaviourHeaders {
    const fn = new cloudfront.Function(this, 'SecurityHeadersFunction', {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(headersFunctionCode()),
    });
    return {
      web: { functionAssociations: [{ function: fn, eventType: cloudfront.FunctionEventType.VIEWER_RESPONSE }] },
      api: { responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS },
    };
  }

  private createWebAcl(flatRatePlan: boolean): CfnWebACL {
    const visibility = (metricName: string): CfnWebACL.VisibilityConfigProperty => ({
      cloudWatchMetricsEnabled: true,
      metricName,
      sampledRequestsEnabled: true,
    });
    return new CfnWebACL(this, 'WebAcl', {
      scope: 'CLOUDFRONT',
      defaultAction: { allow: {} },
      visibilityConfig: visibility('Quantillion'),
      rules: [
        {
          name: 'ApiRateLimit',
          priority: 0,
          // Custom responses need the Pro plan or pay-as-you-go. The client treats a non-JSON 403 like a 429.
          action: { block: flatRatePlan ? {} : { customResponse: { responseCode: 429 } } },
          statement: {
            rateBasedStatement: {
              aggregateKeyType: 'IP',
              limit: 300,
              evaluationWindowSec: 300,
              scopeDownStatement: {
                byteMatchStatement: {
                  fieldToMatch: { uriPath: {} },
                  positionalConstraint: 'STARTS_WITH',
                  searchString: '/api/',
                  textTransformations: [{ priority: 0, type: 'NONE' }],
                },
              },
            },
          },
          visibilityConfig: visibility('ApiRateLimit'),
        },
        {
          name: 'AwsCommonRules',
          priority: 1,
          overrideAction: { none: {} },
          statement: { managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesCommonRuleSet' } },
          visibilityConfig: visibility('AwsCommonRules'),
        },
      ],
    });
  }

  /**
   * Uploads in the order that never leaves a page pointing at a missing file: API, hashed assets, then the page.
   * Nothing is pruned, so a tab opened before the deploy can still load its old assets.
   */
  private deployWeb(bucket: Bucket, distribution: cloudfront.Distribution, webDir: string, api: lambda.Function): void {
    const logGroup = new LogGroup(this, 'WebDeployLogs', {
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const shared = { destinationBucket: bucket, prune: false, memoryLimit: 256, logGroup };
    const assets = new BucketDeployment(this, 'WebAssets', {
      ...shared,
      sources: [Source.asset(webDir)],
      exclude: ['*'],
      include: ['assets/*'],
      cacheControl: [CacheControl.fromString('public, max-age=31536000, immutable')],
    });
    const page = new BucketDeployment(this, 'WebPage', {
      ...shared,
      sources: [Source.asset(webDir)],
      exclude: ['assets/*'],
      cacheControl: [CacheControl.fromString('no-cache')],
      distribution,
      distributionPaths: ['/*'],
    });
    page.node.addDependency(assets, api);
  }

  private createMonitoring(a: { apiFunction: lambda.Function; api: HttpApi; table: Table; topic?: Topic }): void {
    const period = Duration.minutes(5);
    const sum = { period, statistic: 'Sum' };
    const errors = a.apiFunction.metricErrors(sum);
    const throttles = a.apiFunction.metricThrottles(sum);
    const serverErrors = a.api.metricServerError(sum);
    const p95 = a.api.metricLatency({ period, statistic: 'p95' });
    const readThrottles = a.table.metric('ReadThrottleEvents', sum);
    const writeThrottles = a.table.metric('WriteThrottleEvents', sum);

    // Six plain metrics: inside CloudWatch's free ten alarms.
    const alarm = (id: string, metric: cloudwatch.Metric, threshold: number, periods: number, text: string): void => {
      const created = new cloudwatch.Alarm(this, id, {
        metric,
        threshold,
        evaluationPeriods: periods,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription: text,
      });
      if (a.topic) {
        created.addAlarmAction(new SnsAction(a.topic));
        created.addOkAction(new SnsAction(a.topic));
      }
    };
    alarm('LambdaErrors', errors, 3, 1, 'The API function crashed or timed out 3 times in 5 minutes.');
    alarm('LambdaThrottles', throttles, 5, 1, 'The API function hit its concurrency limit.');
    alarm('ApiServerErrors', serverErrors, 5, 1, 'The API answered with 5xx at least 5 times in 5 minutes.');
    alarm('ApiLatency', p95, 1500, 3, 'The slowest 5% of API calls took over 1.5 s for 15 minutes.');
    alarm('TableReadThrottles', readThrottles, 5, 1, 'DynamoDB is refusing reads.');
    alarm('TableWriteThrottles', writeThrottles, 5, 1, 'DynamoDB is refusing writes.');

    const graph = (title: string, left: cloudwatch.IMetric[]): cloudwatch.GraphWidget =>
      new cloudwatch.GraphWidget({ title, left, width: 12, height: 6 });
    new cloudwatch.Dashboard(this, 'Dashboard', {
      dashboardName: this.stackName,
      widgets: [
        [
          graph('API requests and errors', [a.api.metricCount(sum), a.api.metricClientError(sum), serverErrors]),
          graph('API latency (ms)', [a.api.metricLatency({ period, statistic: 'p50' }), p95]),
        ],
        [
          graph('Lambda', [
            errors,
            throttles,
            a.apiFunction.metric('ConcurrentExecutions', { period, statistic: 'Maximum' }),
          ]),
          graph('DynamoDB', [
            a.table.metricConsumedReadCapacityUnits(sum),
            a.table.metricConsumedWriteCapacityUnits(sum),
            readThrottles,
            writeThrottles,
          ]),
        ],
      ],
    });
  }

  private createBudget(settings: Settings): void {
    new CfnBudget(this, 'Budget', {
      budget: {
        budgetName: `${this.stackName}-monthly`,
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: settings.monthlyBudgetUsd, unit: 'USD' },
      },
      notificationsWithSubscribers: [50, 80, 100].map((threshold) => ({
        notification: {
          notificationType: 'ACTUAL',
          comparisonOperator: 'GREATER_THAN',
          threshold,
          thresholdType: 'PERCENTAGE',
        },
        subscribers: [{ subscriptionType: 'EMAIL', address: settings.alertEmail }],
      })),
    });
  }
}

type HeaderOptions = Pick<cloudfront.AddBehaviorOptions, 'responseHeadersPolicy' | 'functionAssociations'>;
interface BehaviourHeaders {
  web: HeaderOptions;
  api: HeaderOptions;
}
