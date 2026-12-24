# Hosting Quantillion on AWS

This guide takes you from no AWS account to a live site with its own domain, automatic deploys, alarms and a spending limit you will hear about. You need to be comfortable typing commands; you do not need to know AWS.

- **Commands are for Windows PowerShell.** Where macOS or Linux differs, the difference is shown. Commands without a note are the same everywhere.
- **Time:** the hands-on part is mostly waiting for AWS. A brand new account may have to wait for AWS to verify it (see [Troubleshooting](#troubleshooting)).
- **What was checked:** the stack is synthesised, covered by assertion tests and linted. **It has not yet been deployed to a real AWS account**, so treat your first deployment as the real test and expect that a step may need adjusting.
- **Prices, plans and support dates were checked on 24 December 2026.** Sources are listed [at the end](#sources). Prices are for `us-east-1`, before tax.

## Contents

1. [What you are building](#1-what-you-are-building)
2. [Create and secure the AWS account](#2-create-and-secure-the-aws-account)
3. [Install the tools](#3-install-the-tools)
4. [Sign in from the terminal](#4-sign-in-from-the-terminal)
5. [Build the game](#5-build-the-game)
6. [Choose your settings](#6-choose-your-settings)
7. [First deployment](#7-first-deployment)
8. [Custom domain](#8-custom-domain)
9. [Automatic deploys from GitHub](#9-automatic-deploys-from-github)
10. [Monitoring](#10-monitoring)
11. [Cost](#11-cost)
12. [Updates, rollback and secrets](#12-updates-rollback-and-secrets)
13. [Before you tell people about it](#13-before-you-tell-people-about-it)
14. [Tear it down](#14-tear-it-down)

[Troubleshooting](#troubleshooting) · [Sources](#sources)

## 1. What you are building

```
                         ┌─ everything else ─▶ S3 bucket (the web page, private)
Browser ─▶ CloudFront ───┤
           (HTTPS, cache, └─ /api/* ─▶ API Gateway ─▶ Lambda (the game server) ─▶ DynamoDB (games, statistics)
            optional WAF)                                    └─▶ Secrets Manager (cookie key)
```

There are no servers to patch, and almost nothing to pay while nobody plays. Everything is described in code in `infra/` using the AWS CDK, which turns TypeScript into a CloudFormation *stack*: a group of resources AWS creates, updates and deletes together.

| Piece | Job |
|---|---|
| **CloudFront** | The public address. Serves the page from locations near the player and forwards `/api/*` |
| **S3** | Stores the built page. Only CloudFront can read it |
| **API Gateway** (HTTP API) | Accepts API calls, at most 100 a second (bursts of 200) |
| **Lambda** | Runs the game server, on Node.js 24. The answers live here and never in the page |
| **DynamoDB** | Stores games and statistics. Protected from deletion, restorable to any second of the last 35 days |
| **Secrets Manager** | Holds two random values AWS generates: the cookie signing key, and the password CloudFront shows the API so nobody can go around it |
| **CloudWatch** | Logs (kept 30 days), six alarms, one dashboard |
| **WAF** (optional) | Blocks an address that makes over 300 API calls in 5 minutes, plus common attacks |
| **Budgets, SNS** (with your email) | Emails you about spending and alarms |

Everything is in the `us-east-1` region (N. Virginia), because CloudFront requires its certificates and firewall rules there. Players everywhere are still served from nearby CloudFront locations.

## 2. Create and secure the AWS account

1. Sign up at <https://aws.amazon.com/>. You need an email address, a phone and a payment card.

2. Know which **account plan** you are on. New accounts start on the *free plan*:

   | | Free plan | Paid plan |
   |---|---|---|
   | Credits | $100, plus up to $100 for completing activities | Same |
   | Charges | None | Whatever exceeds your credits |
   | Ends | After 6 months or when credits run out. **The account then closes**; data is kept 90 days | Never |
   | CloudFront flat-rate plans | Not available | Available |

   The free plan is fine for trying this out. **Upgrade to the paid plan before a public launch**, or the site will disappear when the free plan ends: open <https://console.aws.amazon.com/billing/home?#/freetier/upgrade> and choose **Upgrade account**. This cannot be undone.

3. **Protect the root user** (the email you signed up with): in the console, open the account menu (top right) → **Security credentials** → **Assign MFA device**. Never create access keys for root.

4. **Create an everyday admin user:**
   1. Open **IAM** → **Users** → **Create user**. Name it, for example, `admin`.
   2. Tick **Provide user access to the AWS Management Console**, choose an IAM user if asked, and set a password.
   3. **Attach policies directly** → `AdministratorAccess` → create the user, and note the sign-in URL.
   4. Sign out of root, sign in as `admin`, and assign an MFA device to this user too.

   From now on use root only for billing and account settings.

> **Why not IAM Identity Center?** It is AWS's recommendation for teams. It requires AWS Organizations, and joining an organization ends the free plan at once. If you already use Identity Center, keep it: use `aws configure sso` and `aws sso login` in step 4.

## 3. Install the tools

| Tool | Windows | macOS / Linux | Check |
|---|---|---|---|
| Node.js **22** | Installer from <https://nodejs.org/en/download> | Same page | `node --version` → `v22.22.2` or later (or `v24.15` or later) |
| Git | Installer from <https://git-scm.com/downloads> | Often present already | `git --version` |
| AWS CLI v2, **2.32 or later** | See below | See below | `aws --version` |

AWS CLI on Windows:

```powershell
msiexec.exe /i https://awscli.amazonaws.com/AWSCLIV2.msi
```

On macOS or Linux:

```sh
curl -fsSL https://awscli.amazonaws.com/v2/install.sh | bash
```

Close and reopen the terminal afterwards. You do not need to install the CDK: it comes with the project and runs as `npx cdk`.

> **PowerShell says "running scripts is disabled on this system"** when you use `npm` or `npx`? Run this once, then reopen the terminal: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

## 4. Sign in from the terminal

```powershell
aws login
```

Enter `us-east-1` if asked for a region. A browser opens; sign in as your `admin` user, not root. This uses your console sign-in and stores no permanent keys. The session lasts up to 12 hours; run `aws login` again when it expires.

Check who you are:

```powershell
aws sts get-caller-identity
```

The `Arn` should end in `user/admin`. `Account` is your 12-digit account number: not a password, but keep it out of the public repository.

## 5. Build the game

```powershell
git clone https://github.com/bennnliu/Quantillion.git
cd Quantillion
npm ci
npm run build
```

`npm run build` writes the page to `apps/web/dist` and the server to `apps/api/dist/lambda`. **Build before every manual deployment**: the deployment uploads whatever is in those folders. If they are missing it stops with "Build output is missing".

Preview exactly what AWS would be asked to create, without contacting AWS:

```powershell
npm run synth
```

(`synth` also works without a build, using marked placeholder files. AWS will refuse to deploy a template made that way.)

## 6. Choose your settings

```powershell
Copy-Item infra/deploy.config.example.json infra/deploy.config.json
notepad infra/deploy.config.json
```

macOS/Linux: `cp infra/deploy.config.example.json infra/deploy.config.json`, then use any editor.

For the first deployment, **set only `alertEmail`** and leave the rest.

| Setting | Default | Meaning |
|---|---|---|
| `alertEmail` | empty | Receives alarms, and warnings at 50, 80 and 100% of the budget. Empty means no emails and no budget |
| `monthlyBudgetUsd` | `20` | Budget for the **whole AWS account**. It warns; it does not stop spending |
| `freePlan` | `false` | Puts the site on CloudFront's $0 flat-rate plan with WAF included. Paid account plan only. See [Cost](#11-cost) |
| `enableWaf` | `false` | Adds WAF at pay-as-you-go prices. Not needed with `freePlan` |
| `reservedConcurrency` | `0` (off) | Caps how many copies of the server run at once. New accounts cannot use it yet; see [step 13](#13-before-you-tell-people-about-it) |
| `domainName`, `hostedZoneName`, `hostedZoneId`, `certificateArn` | empty | See [Custom domain](#8-custom-domain) |

This file is ignored by git, so your email address stays private. A misspelled setting stops the deployment with an explanation.

**Every deployment applies the whole file.** Removing `domainName` from it removes the domain from the site.

## 7. First deployment

**7.1 Bootstrap.** Once per account, this creates the storage and roles the CDK needs. PowerShell:

```powershell
cd infra
$ACCOUNT = aws sts get-caller-identity --query Account --output text
npx cdk bootstrap "aws://$ACCOUNT/us-east-1"
```

macOS/Linux:

```sh
cd infra
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
npx cdk bootstrap "aws://$ACCOUNT/us-east-1"
```

**7.2 Deploy** (still in `infra`):

```powershell
npx cdk deploy Quantillion --outputs-file cdk-outputs.json
```

The CDK lists the permissions it will create and asks `Do you wish to deploy these changes (y/n)?`. Answer `y`. CloudFront is the slow part. At the end you see `Quantillion.SiteUrl = https://….cloudfront.net`. The outputs are also saved in `infra/cdk-outputs.json`, which git ignores.

**7.3 Check it:**

```powershell
node smoke.mjs
```

This checks that the page loads with its security headers, that the server has its questions, that the database and secret work, and that the API refuses calls that go around CloudFront. All four lines should say `ok`.

**7.4 Play one complete game** in the browser, including a reload in the middle of a round. No script replaces this.

**7.5 Confirm the alarm email.** AWS sends "Subscription Confirmation" to `alertEmail`. Click its link, or alarms will not reach you. (Budget warnings need no confirmation.)

You are live. Return to the repository root with `cd ..`.

## 8. Custom domain

Pick **A** if your domain's DNS is at Route 53 (AWS), **B** if it is anywhere else. The examples use `play.example.com`.

### A. DNS at Route 53

1. Get a hosted zone. If you buy the domain in the console under **Route 53** → **Registered domains**, one is created for you. For a domain bought elsewhere, create one under **Route 53** → **Hosted zones**, then enter its four name servers at your registrar and wait until that has taken effect.

2. Find the zone's id, which is the part after `/hostedzone/`:

   ```powershell
   aws route53 list-hosted-zones --query "HostedZones[].[Name,Id]" --output text
   ```

3. Set in `infra/deploy.config.json`:

   ```json
   "domainName": "play.example.com",
   "hostedZoneName": "example.com",
   "hostedZoneId": "Z0123456789ABC"
   ```

4. Deploy as in 7.2. The certificate, its validation and the DNS records are created for you.

### B. DNS elsewhere (Cloudflare, Namecheap, …)

1. Request a certificate. The region must be `us-east-1`:

   ```powershell
   $CERT = aws acm request-certificate --domain-name play.example.com --validation-method DNS --region us-east-1 --query CertificateArn --output text
   aws acm describe-certificate --certificate-arn $CERT --region us-east-1 --query "Certificate.DomainValidationOptions[0].ResourceRecord"
   ```

   macOS/Linux: write the first line as `CERT=$(aws acm request-certificate … --output text)` and use `"$CERT"` in the second. If the record is empty, wait a few seconds and repeat the second command.

2. Create the CNAME record it shows at your DNS provider. At Cloudflare, set it to **DNS only**. Leave it there for good: AWS uses it to renew the certificate.

3. Wait for the certificate. This returns when it is issued:

   ```powershell
   aws acm wait certificate-validated --certificate-arn $CERT --region us-east-1
   ```

4. Set `domainName` and `certificateArn` (the value of `$CERT`) in `infra/deploy.config.json`, leave the two zone settings empty, and deploy as in 7.2.

5. Create a CNAME record for `play` pointing to the `DistributionDomain` output (`….cloudfront.net`). A bare domain such as `example.com` needs a provider that supports ALIAS records or CNAME flattening.

Either way, finish with `node smoke.mjs` in `infra`. Browsers will insist on HTTPS for this host name for a year after a visit, because the site sends an HSTS header.

## 9. Automatic deploys from GitHub

After this step, every merge to `main` that passes the CI workflow is deployed and smoke-tested. GitHub proves its identity to AWS with a short-lived token (OIDC), so no AWS key is stored anywhere.

**9.1 Check which repository will be trusted.** `githubSubject` in `infra/cdk.json` must match this repository and branch exactly:

```
repo:bennnliu@<owner id>/Quantillion@<repository id>:ref:refs/heads/main
```

GitHub uses this form, with permanent numeric ids, for repositories created after 15 July 2026, and this one is newer. The ids are public. Compare them with `"id"` and `"owner": { "id" }` at <https://api.github.com/repos/bennnliu/Quantillion>. If you rename the repository or deploy from a fork, edit the value and repeat 9.2.

**9.2 Create the role**, once, from `infra`:

```powershell
npx cdk deploy QuantillionCi
```

An AWS account can hold only one GitHub identity provider. If the command fails because it already exists, add `-c githubProviderArn=<its ARN>` (find it under **IAM** → **Identity providers**).

**9.3 Store two secrets.** On GitHub open **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:

| Name | Value |
|---|---|
| `AWS_ACCOUNT_ID` | Your 12-digit account number |
| `DEPLOY_CONFIG` | The complete contents of `infra/deploy.config.json` |

Neither is a password, but build logs of a public repository are public, and GitHub hides secrets in logs. **When you change `deploy.config.json`, update `DEPLOY_CONFIG` too**, or the next automatic deploy will undo your change.

**9.4 Add the workflow.** From the repository root:

```powershell
git switch -c deploy-workflow
Copy-Item infra/github/deploy.yml .github/workflows/deploy.yml
git add .github/workflows/deploy.yml
git commit -m "Deploy to AWS after CI passes on main"
git push -u origin deploy-workflow
```

macOS/Linux: `cp` instead of `Copy-Item`. Open the pull request and merge it. Then watch **Actions** → **CI**, followed by **Deploy**.

**9.5 Protect `main`**, because a merge is now a deployment: **Settings** → **Rules** → **Rulesets**, require a pull request and the CI check for `main`.

What this access allows: only workflows running on `main` of this one repository can use the role. The role can use only the CDK's own deployment roles, and those can change anything in the account. So whoever can merge to `main` effectively controls this AWS account. Use the account for this project only.

## 10. Monitoring

**Dashboard:** console → **CloudWatch** → **Dashboards** → `Quantillion`.

**Alarms** (console → **CloudWatch** → **Alarms**, and by email):

| Alarm | Fires when | Look at first |
|---|---|---|
| `LambdaErrors` | 3 crashes or timeouts in 5 minutes | Logs (below) |
| `LambdaThrottles` | 5 refused starts in 5 minutes | Concurrency quota, [step 13](#13-before-you-tell-people-about-it) |
| `ApiServerErrors` | 5 answers with status 5xx in 5 minutes | Logs, then the last deployment |
| `ApiLatency` | Slowest 5% above 1.5 s for 15 minutes | Lambda graph. With very few players, cold starts alone can cause this |
| `TableReadThrottles`, `TableWriteThrottles` | 5 refused reads or writes in 5 minutes | Sudden traffic; usually settles by itself |

**Logs of the last hour**, from the repository root. PowerShell:

```powershell
$o = (Get-Content infra/cdk-outputs.json -Raw | ConvertFrom-Json).Quantillion
aws logs tail $o.ApiLogGroup --since 1h --format short --region us-east-1
```

macOS/Linux:

```sh
LOGS=$(node -p "require('./infra/cdk-outputs.json').Quantillion.ApiLogGroup")
aws logs tail "$LOGS" --since 1h --format short --region us-east-1
```

Add `--follow` to keep watching. `reject` entries are answers the game did not recognise, stored without any player identity: they show which answers to add.

**From outside:** any free uptime service can poll `/api/health` on your site. It touches no player data.

## 11. Cost

### What you pay for

| Item | Price | Notes |
|---|---|---|
| API Gateway (HTTP API) | $1.00 per million calls | |
| Lambda (Arm) | $0.20 per million calls + $0.0000133334 per GB-second | First 1M calls and 400,000 GB-seconds each month are free |
| DynamoDB on-demand | $0.625 per million writes, $0.125 per million reads | Storage: first 25 GB free. Recovery backups $0.20 per GB |
| CloudFront, pay-as-you-go | 1 TB and 10M requests a month free; then from $0.085 per GB and $1.00 per million requests (US) | Other regions cost more |
| Secrets Manager | $0.40 a month | |
| CloudWatch | $0 at this size | Six alarms and one dashboard fit in the free 10 and 3. Logs: 5 GB free, then $0.50 per GB |
| WAF, only with `enableWaf` | Until 31 Jan 2027: $7 a month (one ACL, two rules) + $0.60 per million requests. **From 1 Feb 2027:** about $7.30 a month + $0.60 per million | AWS changes WAF pricing on that date |
| Route 53, only with a hosted zone | $0.50 a month | Plus the domain's yearly fee |

### What that means per month

| Games a month | Per day | Server and database | CloudFront | **Total without WAF** | `enableWaf` adds |
|---|---|---|---|---|---|
| 0 | 0 | $0 | $0 | **under $1** | $7 |
| 30,000 | 1,000 | $3 | $0 | **about $4** | $8 |
| 300,000 | 10,000 | $34 | $4 | **about $40** | $16 |
| 3,000,000 | 100,000 | $340 | $131 + data above 1 TB | **about $475 or more** | $92 |

These are estimates, not measurements. Assumed per game: 32 API calls (three tries per round), 30 ms of a 512 MB function per call, 100 database writes, 50 reads, 47 CloudFront requests. That is about $0.11 per 1,000 games. Lambda's free allowance, credits, domain and tax are left out. After a week, compare with **Billing** → **Cost Explorer**, and use the [AWS Pricing Calculator](https://calculator.aws/) for decisions.

### CloudFront flat-rate plans

These replace CloudFront and WAF charges with a fixed price and no overage fees. **Lambda, API Gateway and DynamoDB are still billed separately.**

| Plan | Per month | Allowance | Roughly |
|---|---|---|---|
| Free | $0 | 1M requests, 100 GB | 21,000 games |
| Pro | $15 | 10M requests, 50 TB | 210,000 games |
| Business | $200 | 125M requests, 50 TB | 2.6 million games |

Going over is not billed; AWS warns you, and if it continues for months it may slow the site.

**Suggested path**

1. Start with the defaults: no WAF, pay-as-you-go.
2. Once the account is on the paid plan, set `"freePlan": true` and deploy. You gain WAF for $0. An account can have three Free plans.
3. If you outgrow it, upgrade in the console: **CloudFront** → your distribution → **Manage plan**. Leave `freePlan` as it is; CloudFormation neither notices nor changes the tier.

With `freePlan` the stack uses only features that plan allows. Two details change: a small CloudFront function sets the security headers, and rate-limited players get status 403 instead of 429, which the game handles the same way.

## 12. Updates, rollback and secrets

**Update.** With step 9 in place: merge to `main`. By hand:

```powershell
git pull
npm ci
npm run build
cd infra
npx cdk diff Quantillion
npx cdk deploy Quantillion --outputs-file cdk-outputs.json
node smoke.mjs
cd ..
```

Games in progress survive an update.

**If a deployment fails**, CloudFormation returns to the previous state by itself. Read the first `FAILED` line, fix the cause, deploy again. If the stack is stuck in `UPDATE_ROLLBACK_FAILED`, run `npx cdk rollback Quantillion` in `infra`.

**If a deployment succeeds but the game is broken**, go back to the last good commit. Fastest first:

1. **GitHub:** **Actions** → **Deploy** → **Run workflow**, keep the branch `main`, and paste the good commit's full id. Then revert the bad change on `main`, or the next merge brings it back.
2. **From your computer:**

   ```powershell
   git switch --detach <good commit>
   npm ci
   npm run build
   cd infra
   npx cdk deploy Quantillion --outputs-file cdk-outputs.json
   node smoke.mjs
   cd ..
   git switch main
   ```

`/api/health` shows the version (commit) that is live. Rolling back changes code, never stored games.

**Restore data.** DynamoDB can recreate the table as of any second in the last 35 days, always as a **new** table: console → **DynamoDB** → the table → **Backups** → **Restore**. The game keeps using the original, so copy back what you need. Losing the data costs players their unfinished games and the statistics; there are no accounts.

**Rotate the cookie key**, for example if it leaked:

1. Console → **Secrets Manager** → the secret (`SecretName` output) → **Retrieve secret value** → **Edit**.
2. Change `cookieSecret` to `<new>,<old>`: a new random text of at least 32 letters and digits, a comma, the old value. Do not touch `originVerify`. If the old key leaked, leave it out; everyone then starts as a new player.
3. Restart the server so it reads the change. From the repository root:

   ```powershell
   $o = (Get-Content infra/cdk-outputs.json -Raw | ConvertFrom-Json).Quantillion
   aws lambda update-function-configuration --function-name $o.ApiFunctionName --description "Cookie key rotated" --region us-east-1
   ```

   macOS/Linux: `FN=$(node -p "require('./infra/cdk-outputs.json').Quantillion.ApiFunctionName")`, then the same command with `"$FN"`.
4. After about two months, remove `,<old>` the same way.

**Rotate the origin password** (`originVerify`): the API refuses all calls until both sides match, so expect a few minutes of downtime. Change it in the secret; change the `x-origin-verify` header to the same value under **CloudFront** → the distribution → **Origins** → the API origin; then restart the server as above.

**Keep the Lambda runtime current.** The server runs on Node.js 24, which AWS supports until 30 April 2028. (Node.js 22 would have ended on 30 May 2027.) To move later, change `NODEJS_24_X` in `infra/lib/quantillion-stack.ts`; Node.js 26 is supported until 30 April 2029.

## 13. Before you tell people about it

- [ ] The AWS account is on the **paid plan** (step 2).
- [ ] The alarm email is confirmed (7.5).
- [ ] WAF is on, through `freePlan` or `enableWaf`.
- [ ] `LAUNCH_DAY` in `packages/shared/src/constants.ts` is your launch day. That day becomes Sheet No. 1. Do not change it later.
- [ ] **Lambda concurrency.** New accounts have a reduced limit; people report 10 instead of the standard 1,000. Check yours:

  ```powershell
  aws lambda get-account-settings --region us-east-1 --query "AccountLimit.ConcurrentExecutions"
  ```

  Below 1,000: open **Service Quotas** → **AWS Lambda** → **Concurrent executions** → **Request increase at account level**. AWS also raises it by itself with use. Once it is at least 150, you can set `"reservedConcurrency": 50` as a cost brake: AWS insists that 100 stay unreserved.
- [ ] **The midnight rush.** Everyone gets a new sheet at 00:00 New York time. The API's limit of 100 calls a second suits very roughly 700 people playing at the same moment. If you expect more, raise `rateLimit` and `burstLimit` in `infra/lib/quantillion-stack.ts` and load-test against your own site first.
- [ ] You have played a full game on a real iPhone and a real Android phone.

## 14. Tear it down

This deletes the site for good. The folders from `npm run build` must exist, because the CDK reads the whole project first.

1. Note the table name, then delete the stack:

   ```powershell
   cd infra
   $TABLE = (Get-Content cdk-outputs.json -Raw | ConvertFrom-Json).Quantillion.TableName
   npx cdk destroy Quantillion
   ```

   macOS/Linux: `TABLE=$(node -p "require('./cdk-outputs.json').Quantillion.TableName")`

2. The table with all games is kept on purpose. To delete it too, **permanently**:

   ```powershell
   aws dynamodb update-table --table-name $TABLE --no-deletion-protection-enabled --region us-east-1
   aws dynamodb delete-table --table-name $TABLE --region us-east-1
   ```

3. If you set up step 9: `npx cdk destroy QuantillionCi`, delete `.github/workflows/deploy.yml` and the two GitHub secrets.

4. If nothing else in the account uses the CDK, empty the `cdk-hnb659fds-assets-…` bucket in the S3 console, then delete the `CDKToolkit` stack in the CloudFormation console and any leftover bucket of that name.

5. Remove what you made by hand: the DNS records, the certificate from 8B, and the hosted zone.

6. Look at **Billing** a few days later. It should show nothing new.

## Troubleshooting

| What you see | Why, and what to do |
|---|---|
| `running scripts is disabled on this system` | See step 3 |
| `Build output is missing` | Run `npm run build` in the repository root |
| `PLACEHOLDER BUILD` | The template was made without a build. Run `npm run build`, then `npx cdk deploy` |
| `Unable to resolve AWS account`, `no credentials`, `ExpiredToken` | Run `aws login` again, then `aws sts get-caller-identity`. If you use a named profile, add `--profile <name>` to the `cdk` command |
| `This stack uses assets, so the toolkit stack must be deployed` | Do step 7.1 |
| `Your account must be verified before you can add new CloudFront resources` | A check on some new accounts. Open a case in **Support Center** (account and billing cases are free) quoting the message, and deploy again once it is resolved. This can take days |
| `decreases account's UnreservedConcurrentExecution below its minimum value` | Set `reservedConcurrency` to `0` (step 13) |
| First deployment failed; the stack is `ROLLBACK_COMPLETE` | Fix the cause and deploy again; the CDK replaces the failed stack. A protected, empty table may remain: delete it as in step 14.2 |
| Certificate stays `Pending validation` | The CNAME is missing or wrong. Some providers add your domain twice (`_x.play.example.com.example.com`): enter only the part before your domain |
| `One or more of the CNAMEs you provided are already associated with a different resource` | Another CloudFront distribution uses this name. Remove it there first |
| Deployment fails at `FreePlan` | The account is still on the free account plan, or has three Free plans already. Set `freePlan` to `false`, or upgrade the account |
| `cdk destroy` fails at the distribution with `freePlan` | Cancel the plan under **CloudFront** → the distribution → **Manage plan**, then repeat |
| Page loads, every API call gives 403 | The two copies of `originVerify` differ. See "Rotate the origin password", or you were rate-limited: wait five minutes |
| API calls give 429 | A rate limit. Many players behind one network address share the WAF limit of 300 calls in 5 minutes |
| API calls give 500 or 503 | Read the logs (step 10) |
| Old version after a deployment | Reload once. Check the version at `/api/health` |
| GitHub: `Not authorized to perform sts:AssumeRoleWithWebIdentity` | `githubSubject` does not match. In CloudTrail → **Event history**, search for the event `AssumeRoleWithWebIdentity`: its `userName` is what GitHub sent. Put exactly that in `infra/cdk.json` if it is your repository's `main`, then repeat 9.2 |
| GitHub: Deploy never starts | It starts only after a workflow named exactly `CI` succeeds for a push to `main` |

## Sources

All read on 24 December 2026, some through copies stored in the preceding weeks. Prices change: recheck before you commit money.

- Account plans and credits: [Free Tier plans](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html), [Free Tier FAQs](https://aws.amazon.com/free/free-tier-faqs/), [upgrading](https://docs.aws.amazon.com/accounts/latest/reference/upgrade-account.html)
- `aws login`: [AWS CLI guide](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html). [Installing the CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)
- Runtimes: [Lambda runtimes and end dates](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html), [Node.js versions for the CDK](https://docs.aws.amazon.com/cdk/v2/guide/node-versions.html) (22 until 30 October 2027)
- CDK: [bootstrapping](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-env.html)
- Lambda limits: [quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html), [reserved concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html), [reports of 10 on new accounts](https://repost.aws/questions/QUto8jBkZtQfSL-Qr3XEHybg/what-can-i-do-about-lambda-concurrency-being-set-to-10-in-new-accounts-even-though-default-is-1000)
- CloudFront: [flat-rate plan prices](https://docs.aws.amazon.com/PricingPlanManager/latest/UserGuide/plans.html), [what each plan includes](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html), [CloudFormation support, September 2026](https://aws.amazon.com/about-aws/whats-new/2026/09/cloudfront-flat-rate-pricing-plans-api/), [pay-as-you-go prices](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/), [account verification reports](https://repost.aws/questions/QUVHuE4_QRTb-EKkAZbCKffw/your-account-must-be-verified-before-you-can-add-new-cloudfront-resources)
- Prices: [API Gateway](https://aws.amazon.com/api-gateway/pricing/), [Lambda](https://aws.amazon.com/lambda/pricing/) (the Arm rate is from a [third-party guide](https://www.dash0.com/guides/aws-lambda-cost-guide), because the AWS table could not be read), [DynamoDB](https://aws.amazon.com/dynamodb/pricing/on-demand/), [WAF, including the February 2027 change](https://aws.amazon.com/waf/pricing), [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/), [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/), [Route 53](https://aws.amazon.com/route53/pricing/)
- GitHub: [permanent ids in OIDC subjects, April 2026](https://github.blog/changelog/2026-04-23-immutable-subject-claims-for-github-actions-oidc-tokens), [OIDC reference](https://docs.github.com/en/actions/reference/security/oidc), [configure-aws-credentials](https://github.com/aws-actions/configure-aws-credentials)
