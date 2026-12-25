/** Deployment settings. All optional; see docs/AWS.md for what each one does and costs. */
export interface Settings {
  /** Where everything except CloudFront runs. AWS projects (the new AWS experience) allow only their selected Region. */
  region: string;
  /** Receives alarms and budget warnings. Empty: no emails and no budget. */
  alertEmail: string;
  /** Budget for the whole AWS account, in US dollars. */
  monthlyBudgetUsd: number;
  /** Subscribe the distribution to the CloudFront Free flat-rate plan ($0, includes WAF). Needs an AWS account on the paid plan. */
  freePlan: boolean;
  /** Pay-as-you-go WAF. Implied by freePlan. Both need region us-east-1, the only place CloudFront's web ACL can be created. */
  enableWaf: boolean;
  /** Upper limit of parallel Lambda executions. 0 = no reservation (new accounts cannot reserve any). */
  reservedConcurrency: number;
  /** For example play.example.com. */
  domainName: string;
  /** Route 53 hosted zone. Leave both empty when DNS is hosted elsewhere. */
  hostedZoneName: string;
  hostedZoneId: string;
  /** An issued ACM certificate in us-east-1. Optional only when region is us-east-1 and the zone is in Route 53. */
  certificateArn: string;
}

export const DEFAULT_SETTINGS: Settings = {
  region: 'us-east-2',
  alertEmail: '',
  monthlyBudgetUsd: 20,
  freePlan: false,
  enableWaf: false,
  reservedConcurrency: 0,
  domainName: '',
  hostedZoneName: '',
  hostedZoneId: '',
  certificateArn: '',
};

const KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];

/** `json` comes from deploy.config.json or Q_DEPLOY_CONFIG; `context` reads `cdk -c name=value`, which wins. */
export function parseSettings(json: string | undefined, context: (key: string) => unknown = () => undefined): Settings {
  let file: Record<string, unknown> = {};
  if (json?.trim()) {
    try {
      // Notepad and Windows PowerShell may write a byte order mark.
      file = JSON.parse(json.replace(/^\uFEFF/, ''));
    } catch (error) {
      throw new Error(`Deployment settings are not valid JSON: ${(error as Error).message}`);
    }
    if (typeof file !== 'object' || file === null || Array.isArray(file)) {
      throw new Error('Deployment settings must be a JSON object.');
    }
  }
  for (const key of Object.keys(file)) {
    if (!KEYS.includes(key as keyof Settings)) {
      throw new Error(`Unknown deployment setting "${key}". Known settings: ${KEYS.join(', ')}.`);
    }
  }
  const merged: Record<string, unknown> = {};
  for (const key of KEYS) merged[key] = coerce(key, context(key) ?? file[key] ?? DEFAULT_SETTINGS[key]);
  const settings = merged as unknown as Settings;
  check(settings);
  return settings;
}

function coerce(key: keyof Settings, value: unknown): string | number | boolean {
  switch (typeof DEFAULT_SETTINGS[key]) {
    case 'boolean':
      if (value === true || value === 'true') return true;
      if (value === false || value === 'false') return false;
      throw new Error(`Setting "${key}" must be true or false.`);
    case 'number': {
      const number = typeof value === 'string' && value.trim() ? Number(value) : value;
      if (typeof number !== 'number' || !Number.isInteger(number) || number < 0) {
        throw new Error(`Setting "${key}" must be a whole number, 0 or more.`);
      }
      return number;
    }
    default:
      if (typeof value !== 'string') throw new Error(`Setting "${key}" must be text.`);
      return value.trim();
  }
}

function check(s: Settings): void {
  if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(s.region)) {
    throw new Error('Setting "region" must be an AWS Region such as us-east-2.');
  }
  const global = s.region === 'us-east-1';
  if (!global && (s.enableWaf || s.freePlan)) {
    throw new Error(
      '"enableWaf" and "freePlan" need "region" us-east-1: CloudFront\'s firewall cannot be created elsewhere.',
    );
  }
  if (s.alertEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.alertEmail)) {
    throw new Error('Setting "alertEmail" is not an email address.');
  }
  if (s.monthlyBudgetUsd < 1) throw new Error('Setting "monthlyBudgetUsd" must be at least 1.');
  if (Boolean(s.hostedZoneName) !== Boolean(s.hostedZoneId)) {
    throw new Error('Set both "hostedZoneName" and "hostedZoneId", or neither.');
  }
  if (!s.domainName) {
    if (s.hostedZoneId || s.certificateArn) throw new Error('"hostedZoneId" and "certificateArn" need "domainName".');
    return;
  }
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(s.domainName)) {
    throw new Error('Setting "domainName" must be a plain lower-case host name such as play.example.com.');
  }
  if (!s.certificateArn && !(global && s.hostedZoneId)) {
    throw new Error(
      '"domainName" needs "certificateArn". Only in us-east-1 can the hosted zone (name and id) replace it.',
    );
  }
  if (s.hostedZoneName && s.domainName !== s.hostedZoneName && !s.domainName.endsWith(`.${s.hostedZoneName}`)) {
    throw new Error(`"${s.domainName}" is not inside the hosted zone "${s.hostedZoneName}".`);
  }
  if (s.certificateArn && !s.certificateArn.startsWith('arn:aws:acm:us-east-1:')) {
    throw new Error('"certificateArn" must be an ACM certificate in us-east-1: CloudFront accepts no other region.');
  }
}
