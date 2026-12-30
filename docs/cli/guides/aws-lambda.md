---
title: EventBridge Scheduler and Lambda API monitoring
description: "API monitoring with EventBridge Scheduler and AWS Lambda, step by step: bundle the checks with stainlex monitor, deploy with SAM, verify runs, tear down."
order: 4
group: Deploy monitors
---

# API monitoring with EventBridge Scheduler and AWS Lambda

This guide deploys API monitoring with EventBridge Scheduler and AWS Lambda. `stainlex monitor` bundles your check files into a Lambda function and writes a SAM template. EventBridge Scheduler invokes the function every minute, and the function runs the checks that are due. It keeps their state and HTML reports in one S3 bucket and posts a failing check to Slack. Checks with scripts work, because the bundle ships Deno as a Lambda layer. Use it for one AWS Lambda API health check or a multi-step workflow.

Why monitor from Lambda, and when another runner fits better: [API monitoring on AWS Lambda](https://stainlex.dev/api-monitoring-aws-lambda).

**What was run for real.** Every `stainlex` command and output below comes from the released CLI, `@stainlex/cli`, run on 2026-12-15 on Windows. The generated template passed `sam validate --lint` (SAM CLI 1.175.0) and `cfn-lint` 1.63.0. Nothing was deployed to AWS: the `sam` and `aws` steps follow AWS's documentation, and their output is not shown.

## How EventBridge Scheduler triggers the Lambda

```text
EventBridge Scheduler: rate(1 minute), no retries, events older than 60 s dropped
        │  invokes
        ▼
Lambda function (nodejs24.x, x86_64, 512 MB, 300 s timeout, reserved concurrency 1)
  function/index.mjs + monitor-data.mjs    ← your checks, bundled
  layer: Deno at /opt/bin/deno             ← only when a check has a script
        │ runs the checks that are due
        ├── your API: the requests in monitors/*.monitor.yml
        ├── Slack: one message when a check fails
        └── S3 bucket (private, encrypted): monitor-state.json + reports/<time>.html
```

Reserved concurrency 1, no retries and the 60-second event age stop two runs from overlapping. A check's own `schedule` still decides when it runs: an hourly check runs once an hour.

## Before you start

- An AWS account, and the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) with credentials that can create IAM roles, a Lambda function, a schedule and an S3 bucket.
- Node.js 24 or later, to run `npx @stainlex/cli`.
- Check files in a `monitors/` folder. This guide uses the [example checks](monitors/): copy the five files into `monitors/`, or use your own.

They are `booker-auth` (a login other checks reuse), `booking-lifecycle` (a 9-step workflow with a before-script and an after-script, every 5 minutes, Slack on failure), `httpbin-features` (request shapes, every 15 minutes) and `posts-contract` (JSON arrays, hourly).

Run them once on your machine first (the booking values are restful-booker's public demo login):

```sh
$ export BOOKER_USERNAME=admin BOOKER_PASSWORD=password123 HTTPBIN_USER=monitor-user HTTPBIN_PASSWORD=s3cret-pass
$ stainlex monitor run --dir monitors --no-notify
PASS booker-auth (697 ms)
PASS booking-lifecycle (4541 ms)
PASS httpbin-features (2862 ms)
PASS posts-contract (267 ms)
4 of 4 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

## Step 1: fetch the Linux Deno for the layer

Lambda runs Linux on x86-64, so a bundle with scripts needs that Deno, whatever machine you bundle on. Without it, `bundle` stops and says what to run:

```sh
$ npx --yes @stainlex/cli monitor bundle --target aws-lambda
error Monitor/BundleScriptUnsupported
  No Deno is at C:\Users\me\AppData\Local\stainlex\deno\2.9.8\linux-x64\deno, and the aws-lambda layer runs the checks' scripts with it. Run `stainlex monitor setup --platform linux-x64`, or set STAINLEX_TOOLCHAIN_DENO to a Linux x64 Deno.
```

```sh
$ npx --yes @stainlex/cli monitor setup --platform linux-x64
fetching https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-unknown-linux-gnu.zip
…
Deno: C:\Users\me\AppData\Local\stainlex\deno\2.9.8\linux-x64\deno
Script libraries: C:\Users\me\AppData\Local\stainlex\deno-dir
```

If none of your checks has a script, skip this step.

## Step 2: bundle the checks for AWS Lambda

```sh
$ npx --yes @stainlex/cli monitor bundle --target aws-lambda
Wrote dist/monitor-aws-lambda/bundle-summary.json
Wrote dist/monitor-aws-lambda/function/index.mjs
Wrote dist/monitor-aws-lambda/function/monitor-data.mjs
Wrote dist/monitor-aws-lambda/layer/bin/deno
Wrote dist/monitor-aws-lambda/layer/deno-dir
Wrote dist/monitor-aws-lambda/layer/sandbox/runscope-shim.ts
Bundled 4 checks (18 steps, 5 scripts, 3 validators) for aws-lambda: 5 files, 197.2 MiB unzipped; one run makes at most 153 outbound requests.
Script fetches are not bounded and are not included in that count.
```

- `function/` is the Lambda code: the runner and your checks, compiled.
- `layer/` holds Deno and its script libraries. It is written only when a check has a script, and it is most of the size.
- 197.2 MiB is under Lambda's limit of 250 MB unzipped for a function and its layers; `bundle` refuses a bigger bundle with `Monitor/BundleTooLarge`.
- "at most 153 outbound requests" is the worst case of one run, retries included. One run must finish inside the 300-second timeout.

`bundle` writes only into an absent or empty directory. To bundle again, delete `dist/monitor-aws-lambda` or pass `--out`.

## Step 3: generate the SAM template next to the bundle

```sh
$ npx --yes @stainlex/cli monitor init --target aws-lambda --output dist/monitor-aws-lambda
Wrote dist/monitor-aws-lambda/template.yaml
```

`--output` puts `template.yaml` beside `function/` and `layer/`, which its `CodeUri` and `ContentUri` name. `init` never overwrites a file.

## Step 4: read the generated template

`dist/monitor-aws-lambda/template.yaml` as `init` wrote it, without its 28-line header comment. The header repeats the deploy steps, says the masked values are still readable in the function's configuration, and lists the provider facts stainlex has not pinned to an AWS page:

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Transform: AWS::Serverless-2016-10-31
Description: stainlex monitor runner (Lambda, EventBridge Scheduler, S3)

Parameters:
  ScheduleState:
    Type: String
    Default: ENABLED
    AllowedValues: [ENABLED, DISABLED]
    Description: Set to DISABLED to pause every monitor without deleting the stack.
  BOOKERPASSWORD:
    Type: String
    NoEcho: true
  BOOKERUSERNAME:
    Type: String
    NoEcho: true
  HTTPBINPASSWORD:
    Type: String
    NoEcho: true
  HTTPBINUSER:
    Type: String
    NoEcho: true
  SLACKWEBHOOKURL:
    Type: String
    NoEcho: true

Resources:
  MonitorFunction:
    Type: AWS::Serverless::Function
    Properties:
      # nodejs22.x, nodejs24.x and nodejs26.x are listed as supported (raw 12 G4).
      Runtime: nodejs24.x
      Architectures: [x86_64]
      CodeUri: function/
      Handler: index.handler
      MemorySize: 512
      Timeout: 300
      Role:
        Fn::GetAtt: [MonitorRole, Arn]
      ReservedConcurrentExecutions: 1
      EventInvokeConfig:
        MaximumRetryAttempts: 0
        MaximumEventAgeInSeconds: 60
      # DELETE this Layers block, and the STAINLEX_TOOLCHAIN_DENO variable below, along with the `DenoLayer`
      # resource, when the bundle has no `layer/` directory: `init` does not read the bundle.
      Layers:
        - Ref: DenoLayer
      Environment:
        Variables:
          STAINLEX_MONITOR_BUCKET:
            Ref: MonitorBucket
          # Part of the layer block above: a layer's `bin` is on `/opt/bin` (raw 12 G4).
          STAINLEX_TOOLCHAIN_DENO: /opt/bin/deno
          # Optional: run every check against one named environment, as `--env` does on the command line.
          # STAINLEX_MONITOR_ENVIRONMENT: production
          BOOKER_PASSWORD:
            Ref: BOOKERPASSWORD
          BOOKER_USERNAME:
            Ref: BOOKERUSERNAME
          HTTPBIN_PASSWORD:
            Ref: HTTPBINPASSWORD
          HTTPBIN_USER:
            Ref: HTTPBINUSER
          SLACK_WEBHOOK_URL:
            Ref: SLACKWEBHOOKURL

  # DELETE this resource when the bundle has no `layer/` directory (see the Layers block above).
  DenoLayer:
    Type: AWS::Serverless::LayerVersion
    Properties:
      ContentUri: layer/
      CompatibleRuntimes: [nodejs24.x]
      CompatibleArchitectures: [x86_64]

  MonitorSchedule:
    Type: AWS::Scheduler::Schedule
    Properties:
      ScheduleExpression: rate(1 minute)
      State:
        Ref: ScheduleState
      FlexibleTimeWindow:
        Mode: 'OFF'
      Target:
        Arn:
          Fn::GetAtt: [MonitorFunction, Arn]
        RoleArn:
          Fn::GetAtt: [MonitorScheduleRole, Arn]
        RetryPolicy:
          MaximumRetryAttempts: 0
          MaximumEventAgeInSeconds: 60

  MonitorBucket:
    Type: AWS::S3::Bucket
    Properties:
      PublicAccessBlockConfiguration:
        BlockPublicAcls: true
        BlockPublicPolicy: true
        IgnorePublicAcls: true
        RestrictPublicBuckets: true
      BucketEncryption:
        ServerSideEncryptionConfiguration:
          - ServerSideEncryptionByDefault:
              SSEAlgorithm: AES256

  # The function's role reaches this one bucket and nothing else. One statement lists both `bucket` and `bucket/*`:
  # `ListBucket` acts on the bucket and the object actions on its keys, so each ARN is needed.
  MonitorRole:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: '2012-10-17'
        Statement:
          - Effect: Allow
            Principal:
              Service: lambda.amazonaws.com
            Action: sts:AssumeRole
      ManagedPolicyArns:
        - Fn::Sub: arn:${AWS::Partition}:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
      Policies:
        - PolicyName: MonitorBucketAccess
          PolicyDocument:
            Version: '2012-10-17'
            Statement:
              - Effect: Allow
                Action:
                  - s3:GetObject
                  - s3:PutObject
                  - s3:DeleteObject
                  - s3:ListBucket
                Resource:
                  - Fn::GetAtt: [MonitorBucket, Arn]
                  - Fn::Sub: ${MonitorBucket.Arn}/*

  # The scheduler's role may only invoke this function.
  MonitorScheduleRole:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: '2012-10-17'
        Statement:
          - Effect: Allow
            Principal:
              Service: scheduler.amazonaws.com
            Action: sts:AssumeRole
      Policies:
        - PolicyName: InvokeMonitorFunction
          PolicyDocument:
            Version: '2012-10-17'
            Statement:
              - Effect: Allow
                Action: lambda:InvokeFunction
                Resource:
                  - Fn::GetAtt: [MonitorFunction, Arn]

Outputs:
  MonitorBucketName:
    Description: The bucket that holds the state and the reports.
    Value:
      Ref: MonitorBucket
```

What each part does:

- **`Parameters`.** One masked parameter per `{{env.NAME}}` in your checks, named without the underscores (`BOOKER_PASSWORD` becomes `BOOKERPASSWORD`), mapped back to the variable the check reads. `ScheduleState` pauses every check without deleting anything.
- **`MonitorFunction`.** Node.js 24 on x86-64, 512 MB, a 300-second timeout. `ReservedConcurrentExecutions: 1` and `EventInvokeConfig` with no retry and a 60-second event age mean a late or throttled invocation is dropped, never queued behind a running one.
- **`DenoLayer`.** The `layer/` directory, mounted at `/opt`. If your bundle has no `layer/`, delete the `Layers` block, the `STAINLEX_TOOLCHAIN_DENO` line and this resource.
- **`MonitorSchedule`.** An EventBridge Scheduler schedule, `rate(1 minute)`, with no retries.
- **`MonitorBucket`.** Private and encrypted. It holds `monitor-state.json` and `reports/<time>.html`; the runner keeps the newest 20 reports.
- **The two roles.** The function may read and write this one bucket and write its logs. The scheduler may only invoke this function.

The values are stored as Lambda environment variables, so anyone who can read the function's configuration can read them. The template's header comment shows how a parameter can instead hold a Secrets Manager reference.

## Step 5: validate and deploy with SAM

From the bundle directory:

```sh
cd dist/monitor-aws-lambda
sam validate --lint
sam build
sam deploy --guided
```

For the template above, `sam validate --lint` printed `template.yaml is a valid SAM Template`, and `sam build` printed (the path shortened):

```text
Building codeuri: …\dist\monitor-aws-lambda\function runtime: nodejs24.x architecture: x86_64 functions: MonitorFunction
package.json file not found. Continuing the build without dependencies.
 Running NodejsNpmBuilder:CopySource

Build Succeeded

Built Artifacts  : .aws-sam\build
Built Template   : .aws-sam\build\template.yaml
```

The bundle has no dependencies to install, so the missing `package.json` is expected. The built template still points the layer at `layer/`, which `sam deploy` zips and uploads.

`sam deploy --guided` asks for the deploy settings and saves them to `samconfig.toml` ([AWS docs: deploying with SAM](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/using-sam-cli-deploy.html)). Answer:

- **Stack Name**: for example `stainlex-monitor`.
- **AWS Region**: preferably not the region, or better the account, that hosts the API you are watching. See [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md).
- **Parameter ScheduleState**: `ENABLED`.
- **Parameter BOOKERPASSWORD**, and the other masked ones: the secret values. SAM CLI hides what you type for a `NoEcho` parameter.
- **Allow SAM CLI IAM role creation**: `Y`. The template creates two roles.
- **Confirm changes before deploy**: `Y`, to read the change set first.

SAM zips `function/` and `layer/`, uploads them to its managed S3 bucket and creates a CloudFormation stack. SAM CLI does not save masked values to `samconfig.toml` (SAM CLI 1.175.0 source), so run `sam deploy --guided` for every later deploy and give them again.

## Step 6: run it now and check the result

The schedule fires within a minute. To start a run at once, invoke the function (the stack names it; `stainlex-monitor` is the stack name from step 5):

```sh
aws cloudformation describe-stack-resource --stack-name stainlex-monitor --logical-resource-id MonitorFunction --query StackResourceDetail.PhysicalResourceId --output text
aws lambda invoke --function-name <function-name> response.json
```

The function returns the run's totals: the checks it ran, the ones that failed, and the Slack messages it sent. To see the state and the reports, read the bucket name from the stack's outputs:

```sh
aws cloudformation describe-stacks --stack-name stainlex-monitor --query "Stacks[0].Outputs"
aws s3 cp s3://<bucket-name>/monitor-state.json -
aws s3 ls s3://<bucket-name>/reports/
aws s3 cp s3://<bucket-name>/reports/<time>.html .
```

`monitor-state.json` has one entry per scheduled check, with `lastRunAt` and `lastStatus`, in the same shape as the [GitHub Actions guide](github-actions.md#step-5-run-it-now-and-check-the-result) shows. The function's logs are in CloudWatch, under `/aws/lambda/<function-name>`:

```sh
aws logs tail /aws/lambda/<function-name> --since 10m
```

## Step 7: what a failed check looks like

A failing check posts to the Slack webhook in `SLACK_WEBHOOK_URL`. The message has the same fields as the one in the [GitHub Actions guide](github-actions.md#step-6-what-a-failed-check-looks-like). On Lambda, its Runner field names the provider, and the report path is `s3://<bucket-name>/reports/<time>.html`. That link is not public: open it with your own AWS access.

A failing check does not fail the invocation: the run completed, and its result went to Slack and to the report in S3. Watch Slack, not the function's error metric. An invocation fails only when the run itself cannot complete, for example when the bucket cannot be written (`Monitor/StateUnwritable`).

## Limits and cost of Lambda API monitoring

- **One run a minute at most.** A check scheduled every 5 minutes runs on every fifth invocation. One run must finish within the 300-second timeout, so it stops its checks after 185 seconds and its alerts after 245. The checks it did not reach are `notRun`: no failure, no alert, and due again on the next run, which starts with the checks that have waited longest. The answer counts them as `notRun`. Split the checks across two stacks if that happens often, and keep `Timeout` at 300, because the run counts on it.
- **Size.** A function and its layers may be 250 MB unzipped. This bundle is 197.2 MiB, almost all of it the Deno layer.
- **A run that dies keeps what it found.** A run longer than 15 seconds writes its finished checks to the bucket every 15 seconds. It sends no alert for them until its end. If it dies first, the next run sends them.
- **Cost.** One run a minute is at most 44,640 invocations in a 31-day month. A run that takes 185 seconds makes at most 12 more state writes, and with a history 60 more writes in all. The costs section of the [off-production guide](../../agents/monitor-off-production-cloud.md) weighs that against Lambda's and EventBridge Scheduler's free allowances, with sources. Prices differ by region and change: read AWS's pricing pages before you rely on a figure.
- **Silence alerts nobody.** If the schedule or the account stops, nothing runs and nothing is sent. Add a daily heartbeat check, as the off-production guide describes.

## Tear down

The stack's bucket must be empty before CloudFormation can delete it:

```sh
aws s3 rm s3://<bucket-name> --recursive
sam delete --stack-name stainlex-monitor
```

`sam delete` removes the stack: the function, the schedule, the roles and the bucket. Then check that no Deno layer version is left behind, and delete it if one is:

```sh
aws lambda list-layers
aws lambda delete-layer-version --layer-name <layer-name> --version-number 1
```

To pause instead of deleting, run `sam build` and `sam deploy --guided` again and answer `DISABLED` for `ScheduleState`.

## FAQ

### How do I run a Lambda function on a schedule?

Create an EventBridge Scheduler schedule that targets the function. The generated template does it with an `AWS::Scheduler::Schedule` resource, `rate(1 minute)`, and a role that may only invoke the function.

### Can AWS Lambda run API checks that use scripts?

Yes. Run `stainlex monitor setup --platform linux-x64` before `monitor bundle`, and the bundle ships Deno as a layer. Cloudflare Workers cannot run scripts.

### Where are the secrets stored?

As masked CloudFormation parameters that become the function's environment variables. Anyone who can read the function's configuration can read them. A parameter may hold a Secrets Manager reference instead.

### Why does the Lambda show no errors when a check fails?

A failed check is a result, not a crash: it goes to Slack and to the report in S3. The invocation fails only when the run cannot complete.

### Should I monitor my API from the same AWS account?

Better not. A monitor in the same account or region goes down with production. Run it on another provider, or at least another account and region.

## See also

- [`stainlex monitor bundle`](../commands/monitor-bundle.md) and [`stainlex monitor init`](../commands/monitor-init.md)
- [API monitoring with Cloud Scheduler and Cloud Run](gcp-cloud-run.md)
- [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md)
