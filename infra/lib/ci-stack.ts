import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { Effect, OidcProviderNative, PolicyStatement, Role, WebIdentityPrincipal } from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';

const ISSUER = 'token.actions.githubusercontent.com';

export interface QuantillionCiStackProps extends StackProps {
  /** Exact `sub` claim of the tokens that may deploy. */
  githubSubject: string;
  /** ARN of an existing GitHub OIDC provider: an account can hold only one. */
  existingProviderArn?: string;
}

/** Lets GitHub Actions on the main branch deploy without stored AWS keys. Deployed once, by hand. */
export class QuantillionCiStack extends Stack {
  constructor(scope: Construct, id: string, props: QuantillionCiStackProps) {
    super(scope, id, props);
    const providerArn =
      props.existingProviderArn ??
      new OidcProviderNative(this, 'GitHub', { url: `https://${ISSUER}`, clientIds: ['sts.amazonaws.com'] })
        .oidcProviderArn;

    const role = new Role(this, 'DeployRole', {
      roleName: 'QuantillionDeploy',
      description: 'Assumed by GitHub Actions to deploy Quantillion',
      maxSessionDuration: Duration.hours(1),
      assumedBy: new WebIdentityPrincipal(providerArn, {
        StringEquals: { [`${ISSUER}:aud`]: 'sts.amazonaws.com', [`${ISSUER}:sub`]: props.githubSubject },
      }),
    });
    // The role may only use the roles made by "cdk bootstrap"; those do the actual work.
    role.addToPolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['sts:AssumeRole'],
        resources: ['deploy-role', 'file-publishing-role', 'lookup-role'].map((name) =>
          this.formatArn({
            service: 'iam',
            region: '',
            resource: 'role',
            resourceName: `cdk-hnb659fds-${name}-${this.account}-${this.region}`,
          }),
        ),
      }),
    );
    new CfnOutput(this, 'DeployRoleArn', { value: role.roleArn });
  }
}
