---
title: Cloud Scheduler and Cloud Run API monitoring
description: "API monitoring with Cloud Scheduler and Cloud Run, step by step: generate the files with stainlex monitor, deploy a private service, verify runs."
order: 6
group: Deploy monitors
---

# API monitoring with Cloud Scheduler and Cloud Run

This guide deploys API monitoring with Cloud Scheduler and Cloud Run. `stainlex monitor` writes three files: a Dockerfile that adds your checks to the published `stainlex-monitor` image, a Cloud Run service definition, and a deploy script. Cloud Scheduler calls the private service every minute with an OIDC token, and the service runs the checks that are due. It keeps their state and HTML reports in one Cloud Storage bucket and posts a failing check to Slack. Checks with scripts work, because the image holds Deno.

Why run checks on a serverless runner, and how the three runners compare: [API monitoring on AWS Lambda, Workers and Cloud Run](https://stainlex.dev/api-monitoring-aws-lambda).

**What was run for real.** This is a live deployment. On 2026-12-15 the stainlex maintainer ran every step below with the released CLI, `@stainlex/cli`, against a real Google Cloud project in `asia-south1`, verified the runs and deleted everything. The outputs are from that run, with the project id, project number, service URL hash and bucket name replaced by placeholders (`my-project`, `my-project-stainlex-monitor`). That deploy had four secrets; the files below were generated again with the Slack line added to the example checks, so they also map `SLACK_WEBHOOK_URL`.

## How the Cloud Scheduler cron job calls Cloud Run

```text
Cloud Scheduler job (every minute, UTC, OIDC token, no retries)
        │  POST /run
        ▼
Cloud Run service (private; max 1 instance, 1 request at a time, 300 s timeout)
  image = ghcr.io/stainlexhq/stainlex-monitor:latest + your monitors/
  entry point = stainlex monitor serve --state gs://BUCKET/state.json --report-prefix gs://BUCKET/reports
        │ runs only the checks that are due
        ├── your API: the requests in monitors/*.monitor.yml
        ├── Slack: one message when a check fails
        ├── Secret Manager: one secret per {{env.NAME}}, read when an instance starts
        └── Cloud Storage bucket: state.json + reports/<time>.html
```

A check's own `schedule` still decides when it runs: an hourly check runs once an hour. There is no `monitor bundle` step for Cloud Run: the container already holds the CLI.

## Before you start

- A Google Cloud project with billing, the `gcloud` CLI signed in with `gcloud auth login`, and Docker running.
- A Linux, macOS, WSL or Cloud Shell terminal for the deploy script. On Windows, Git Bash breaks its last step (step 5 shows the fix).
- Check files in a `monitors/` folder. This guide uses the [example checks](monitors/): copy the five files into `monitors/`, or use your own. They are `booker-auth` (a login other checks reuse), `booking-lifecycle` (a 9-step workflow with scripts, every 5 minutes, Slack on failure), `httpbin-features` (request shapes, every 15 minutes) and `posts-contract` (JSON arrays, hourly).

Enable the five APIs the deploy uses:

```sh
$ gcloud services enable run.googleapis.com cloudscheduler.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com storage.googleapis.com --project=my-project
Operation "operations/acf.p2-123456789012-…" finished successfully.
```

## Step 1: generate the Cloud Run files

From the folder that holds `monitors/`:

```sh
$ npx --yes @stainlex/cli monitor init --target gcp-cloud-run
Wrote service.yaml
Wrote deploy-cloud-run.sh
Wrote Dockerfile.cloud-run
```

Run it without `--output`: the deploy script must run from the folder that holds `monitors/`, `service.yaml` and `Dockerfile.cloud-run`, because its `docker build .` copies `monitors/`. `init` never overwrites a file.

## Step 2: read the generated files

Each file below is shown as `init` wrote it, without its header comment, which repeats the steps of this guide and lists the provider facts stainlex has not pinned to a Google Cloud page. `Dockerfile.cloud-run`:

```dockerfile
FROM ghcr.io/stainlexhq/stainlex-monitor:latest
COPY --chown=node:node monitors /work/monitors
# The base image's HEALTHCHECK reads a file `monitor serve` never writes; Cloud Run uses its own probes.
HEALTHCHECK NONE
# The base image's entry point is in exec form, which does not expand variables, so it is replaced whole with a
# shell form that does: the paths come from the variables `service.yaml` sets. `exec` makes node the main process,
# so Cloud Run's stop signal reaches it. `monitor serve` listens on the port Cloud Run sets.
ENTRYPOINT ["sh", "-c", "exec stainlex monitor serve --state \"$STAINLEX_MONITOR_STATE\" --report-prefix \"$STAINLEX_MONITOR_REPORTS\""]
```

It starts from the published image and copies in your checks. The entry point runs `monitor serve`, which answers `POST /run` by running the due checks once.

`service.yaml`:

```yaml
apiVersion: serving.knative.dev/v1
kind: Service
metadata:
  name: __STAINLEX_MONITOR_DEPLOY_SERVICE__
spec:
  template:
    metadata:
      annotations:
        # One instance at most, with one request at a time, so two runs never overlap.
        autoscaling.knative.dev/maxScale: '1'
    spec:
      containerConcurrency: 1
      timeoutSeconds: 300
      serviceAccountName: __STAINLEX_MONITOR_DEPLOY_SERVICE_ACCOUNT__
      containers:
        - image: __STAINLEX_MONITOR_DEPLOY_IMAGE__
          env:
            - name: STAINLEX_MONITOR_STATE
              value: gs://__STAINLEX_MONITOR_DEPLOY_BUCKET__/state.json
            - name: STAINLEX_MONITOR_REPORTS
              value: gs://__STAINLEX_MONITOR_DEPLOY_BUCKET__/reports
            # Optional: run every check against one named environment, as `--env` does on the command line.
            # - name: STAINLEX_MONITOR_ENVIRONMENT
            #   value: production
            - name: BOOKER_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: BOOKER_PASSWORD
                  key: latest
            - name: BOOKER_USERNAME
              valueFrom:
                secretKeyRef:
                  name: BOOKER_USERNAME
                  key: latest
            - name: HTTPBIN_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: HTTPBIN_PASSWORD
                  key: latest
            - name: HTTPBIN_USER
              valueFrom:
                secretKeyRef:
                  name: HTTPBIN_USER
                  key: latest
            - name: SLACK_WEBHOOK_URL
              valueFrom:
                secretKeyRef:
                  name: SLACK_WEBHOOK_URL
                  key: latest
```

`maxScale: '1'` and `containerConcurrency: 1` mean one instance and one request at a time, so two runs never overlap; a call while a run is in flight gets 429 and does nothing. `timeoutSeconds: 300` lets one run take 5 minutes. `STAINLEX_MONITOR_STATE` and `STAINLEX_MONITOR_REPORTS` name the state file and the report folder in the bucket. Each `secretKeyRef` maps one Secret Manager secret per `{{env.NAME}}`, with the same name; no value is written in the file.

`deploy-cloud-run.sh`:

```bash
#!/usr/bin/env bash
set -eu

# Set these before the first run.
STAINLEX_MONITOR_DEPLOY_PROJECT_ID="your-project-id"
STAINLEX_MONITOR_DEPLOY_REGION="us-central1"
STAINLEX_MONITOR_DEPLOY_SERVICE="stainlex-monitor"
STAINLEX_MONITOR_DEPLOY_REPOSITORY="stainlex"
STAINLEX_MONITOR_DEPLOY_BUCKET="your-project-id-stainlex-monitor"
STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_NAME="stainlex-monitor-run"
STAINLEX_MONITOR_DEPLOY_SCHEDULER_ACCOUNT_NAME="stainlex-monitor-scheduler"
STAINLEX_MONITOR_DEPLOY_SCHEDULER_JOB="stainlex-monitor"

STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_EMAIL="${STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_NAME}@${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}.iam.gserviceaccount.com"
STAINLEX_MONITOR_DEPLOY_SCHEDULER_ACCOUNT_EMAIL="${STAINLEX_MONITOR_DEPLOY_SCHEDULER_ACCOUNT_NAME}@${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}.iam.gserviceaccount.com"
STAINLEX_MONITOR_DEPLOY_IMAGE="${STAINLEX_MONITOR_DEPLOY_REGION}-docker.pkg.dev/${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}/${STAINLEX_MONITOR_DEPLOY_REPOSITORY}/${STAINLEX_MONITOR_DEPLOY_SERVICE}:latest"

# Creates a secret when it does not exist and, when a value is given, stores it as a new version. The value goes to
# gcloud on stdin and is never printed.
ensure_secret() {
  # … creates the secret "$1" when it does not exist, then pipes "$2", if set, to gcloud secrets versions add
}

# Runs a command up to five times, five seconds apart: a service account or secret created a moment ago may not be
# visible to IAM yet, so its first binding can fail (eventual consistency).
retry() {
  # … runs "$@" up to five times, five seconds apart
}

# Creates a service account when it does not exist.
ensure_service_account() {
  # … creates the service account "$1" when it does not exist
}

ensure_service_account "${STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_NAME}"
ensure_service_account "${STAINLEX_MONITOR_DEPLOY_SCHEDULER_ACCOUNT_NAME}"

# The bucket holds the state and the run reports. The run account may use the objects of this one bucket and nothing
# else: `roles/storage.objectUser` reads, writes, deletes and lists objects, and cannot change the bucket itself.
if ! gcloud storage buckets describe "gs://${STAINLEX_MONITOR_DEPLOY_BUCKET}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${STAINLEX_MONITOR_DEPLOY_BUCKET}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --location="${STAINLEX_MONITOR_DEPLOY_REGION}" \
    --uniform-bucket-level-access --public-access-prevention
fi
retry gcloud storage buckets add-iam-policy-binding "gs://${STAINLEX_MONITOR_DEPLOY_BUCKET}" \
  --member="serviceAccount:${STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_EMAIL}" --role=roles/storage.objectUser

ensure_secret BOOKER_PASSWORD "${BOOKER_PASSWORD:-}"
retry gcloud secrets add-iam-policy-binding BOOKER_PASSWORD --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" \
  --member="serviceAccount:${STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_EMAIL}" --role=roles/secretmanager.secretAccessor
# … the same three lines for BOOKER_USERNAME, HTTPBIN_PASSWORD, HTTPBIN_USER and SLACK_WEBHOOK_URL

# Pull the published image, add the checks and push the result.
if ! gcloud artifacts repositories describe "${STAINLEX_MONITOR_DEPLOY_REPOSITORY}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --location="${STAINLEX_MONITOR_DEPLOY_REGION}" >/dev/null 2>&1; then
  gcloud artifacts repositories create "${STAINLEX_MONITOR_DEPLOY_REPOSITORY}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --location="${STAINLEX_MONITOR_DEPLOY_REGION}" --repository-format=docker
fi
gcloud auth configure-docker "${STAINLEX_MONITOR_DEPLOY_REGION}-docker.pkg.dev" --quiet
docker build --platform=linux/amd64 -f Dockerfile.cloud-run -t "${STAINLEX_MONITOR_DEPLOY_IMAGE}" .
docker push "${STAINLEX_MONITOR_DEPLOY_IMAGE}"

# Deploy a filled copy of service.yaml. The service is private: no one is granted the invoker role here except the
# scheduler's account below, and `gcloud run services replace` does not make a service public.
STAINLEX_MONITOR_DEPLOY_RENDERED="$(mktemp)"
trap 'rm -f "${STAINLEX_MONITOR_DEPLOY_RENDERED}"' EXIT
sed -e "s|__STAINLEX_MONITOR_DEPLOY_IMAGE__|${STAINLEX_MONITOR_DEPLOY_IMAGE}|g" \
  -e "s|__STAINLEX_MONITOR_DEPLOY_SERVICE__|${STAINLEX_MONITOR_DEPLOY_SERVICE}|g" \
  -e "s|__STAINLEX_MONITOR_DEPLOY_SERVICE_ACCOUNT__|${STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_EMAIL}|g" \
  -e "s|__STAINLEX_MONITOR_DEPLOY_BUCKET__|${STAINLEX_MONITOR_DEPLOY_BUCKET}|g" service.yaml >"${STAINLEX_MONITOR_DEPLOY_RENDERED}"
gcloud run services replace "${STAINLEX_MONITOR_DEPLOY_RENDERED}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --region="${STAINLEX_MONITOR_DEPLOY_REGION}"

# Only the scheduler's account may call the service.
retry gcloud run services add-iam-policy-binding "${STAINLEX_MONITOR_DEPLOY_SERVICE}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --region="${STAINLEX_MONITOR_DEPLOY_REGION}" \
  --member="serviceAccount:${STAINLEX_MONITOR_DEPLOY_SCHEDULER_ACCOUNT_EMAIL}" --role=roles/run.invoker

STAINLEX_MONITOR_DEPLOY_SERVICE_URL="$(gcloud run services describe "${STAINLEX_MONITOR_DEPLOY_SERVICE}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --region="${STAINLEX_MONITOR_DEPLOY_REGION}" --format='value(status.url)')"

# `--attempt-deadline` must be at least the service's `timeoutSeconds` in service.yaml (300), or Scheduler counts a
# long run as failed while the service finishes it; Scheduler's HTTP default is shorter.
# The job calls the service every minute, UTC, with an OIDC token for the service URL. Keep --max-retry-attempts at
# 0 (the default; raw 12 G19): `monitor serve` answers 500 when a run fails, and a retry would run the failed
# monitors a second time at once and report them twice. Raising it is a mistake.
if gcloud scheduler jobs describe "${STAINLEX_MONITOR_DEPLOY_SCHEDULER_JOB}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --location="${STAINLEX_MONITOR_DEPLOY_REGION}" >/dev/null 2>&1; then
  STAINLEX_MONITOR_DEPLOY_SCHEDULER_VERB=update
else
  STAINLEX_MONITOR_DEPLOY_SCHEDULER_VERB=create
fi
gcloud scheduler jobs "${STAINLEX_MONITOR_DEPLOY_SCHEDULER_VERB}" http "${STAINLEX_MONITOR_DEPLOY_SCHEDULER_JOB}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --location="${STAINLEX_MONITOR_DEPLOY_REGION}" \
  --schedule="* * * * *" --time-zone=UTC --uri="${STAINLEX_MONITOR_DEPLOY_SERVICE_URL}/run" --http-method=POST \
  --oidc-service-account-email="${STAINLEX_MONITOR_DEPLOY_SCHEDULER_ACCOUNT_EMAIL}" --oidc-token-audience="${STAINLEX_MONITOR_DEPLOY_SERVICE_URL}" \
  --max-retry-attempts=0 --attempt-deadline=300s
```

What the script creates, in order: a service account for the service and one for the scheduler; the bucket, which only the service's account may use; one secret per name, readable only by the service's account; an Artifact Registry repository; the image, built and pushed; the service, private, callable only by the scheduler's account; and the every-minute Cloud Scheduler job.

Its comment says `monitor serve` "answers 500 when a run fails". That means the run itself failed, for example when the state could not be written. A run whose checks fail answers 200, with the failure count in the body (step 6).

## Step 3: set the values at the top of the script

Under "Set these before the first run", set `STAINLEX_MONITOR_DEPLOY_PROJECT_ID` (here `my-project`), `STAINLEX_MONITOR_DEPLOY_REGION` (`asia-south1`) and `STAINLEX_MONITOR_DEPLOY_BUCKET` (`my-project-stainlex-monitor`; it must be unique across Cloud Storage). Keep the other names, or change them.

## Step 4: export the secret values

The script pipes each value to Secret Manager on stdin, so it is never printed. Leave one unset to keep the version already stored.

```sh
export BOOKER_USERNAME=admin BOOKER_PASSWORD=password123 HTTPBIN_USER=monitor-user HTTPBIN_PASSWORD=s3cret-pass
export SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
```

## Step 5: deploy to Cloud Run

```sh
bash deploy-cloud-run.sh
```

The live run's output, shortened where `…` stands (IAM policy blocks, the other secrets, docker build and push progress):

```text
Created service account [stainlex-monitor-run].
Created service account [stainlex-monitor-scheduler].
Creating gs://my-project-stainlex-monitor/...
…
Created secret [BOOKER_PASSWORD].
Created version [1] of the secret [BOOKER_PASSWORD].
Updated IAM policy for secret [BOOKER_PASSWORD].
…
Created repository [stainlex].
…
#5 [1/2] FROM ghcr.io/stainlexhq/stainlex-monitor:latest
…
latest: digest: sha256:693e1e3520de2e487760118d2cf6b87e2c098eb90f5392135bda511ff4ab6a1e size: 856
Applying new configuration to Cloud Run service [stainlex-monitor] in project [my-project] region [asia-south1]
…
New configuration has been applied to service [stainlex-monitor].
URL: https://stainlex-monitor-123456789012.asia-south1.run.app
Updated IAM policy for service [stainlex-monitor].
…
```

**The Windows gotcha.** Under Git Bash on Windows, the script's last step failed. Its URL lookup (`gcloud run services describe` with a `value(status.url)` format) returned an empty string there, so the Scheduler URI became `/run`, which Git Bash rewrote to a Windows path, and `gcloud scheduler jobs create http` rejected it. On Linux, macOS, WSL or Cloud Shell the script runs as written. On Windows, run it from WSL, or create the job by hand with the service URL (`gcloud run services describe stainlex-monitor --region=asia-south1 --format=json` shows it as `status.url`):

```sh
$ gcloud scheduler jobs create http stainlex-monitor --project=my-project --location=asia-south1 --schedule='* * * * *' --time-zone=UTC --uri=https://stainlex-monitor-xxxxxxxxxx-el.a.run.app/run --http-method=POST --oidc-service-account-email=stainlex-monitor-scheduler@my-project.iam.gserviceaccount.com --oidc-token-audience=https://stainlex-monitor-xxxxxxxxxx-el.a.run.app --max-retry-attempts=0 --attempt-deadline=300s
…
schedule: '* * * * *'
state: ENABLED
…
```

## Step 6: check that it runs

The service is private. A request without a token gets 403:

```sh
$ curl -i -X POST -H "Content-Length: 0" https://stainlex-monitor-xxxxxxxxxx-el.a.run.app/run
HTTP/1.1 403 Forbidden
content-type: text/html; charset=UTF-8
server: Google Frontend
```

(Without `Content-Length`, Google's front end answers 411 before it checks the token.) To start a run at once instead of waiting for the next minute:

```sh
gcloud scheduler jobs run stainlex-monitor --project=my-project --location=asia-south1
```

The bucket after the first two scheduled calls:

```sh
$ gcloud storage ls -l gs://my-project-stainlex-monitor/reports/
      3866  2026-12-15T15:46:49Z  gs://my-project-stainlex-monitor/reports/2026-12-15T15-46-43.065Z.html
      1030  2026-12-15T15:47:02Z  gs://my-project-stainlex-monitor/reports/2026-12-15T15-47-01.965Z.html
TOTAL: 2 objects, 4896 bytes (4.78kiB)

$ gcloud storage cat gs://my-project-stainlex-monitor/state.json
{
  "schemaVersion": 1,
  "checks": [
    {
      "name": "booking-lifecycle",
      "lastRunAt": "2026-12-15T15:46:43.093Z",
      "lastStatus": "passed",
      "consecutiveFailures": 0,
      "failingSince": null,
      "scheduleIntervalMs": 300000
    },
    …
  ]
}
```

The service's request log, read with `gcloud logging read` and filtered to `/run` (status, latency, caller):

```text
2026-12-15T15:47:01.956058Z POST 200 0.551409635s Google-Cloud-Scheduler
2026-12-15T15:46:43.036639Z POST 200 6.480644177s Google-Cloud-Scheduler
2026-12-15T15:45:34.052662Z POST 403 0s curl/8.14.1
```

The first scheduled call took 6.5 seconds: a cold start plus the three scheduled checks, all passed. The next minute's call took 0.55 seconds; nothing was due, and it still wrote a small report. The 403 is the unauthenticated curl.

Day to day: `gcloud storage cp gs://my-project-stainlex-monitor/reports/<time>.html .` to open a report, and `gcloud scheduler jobs pause stainlex-monitor --location=asia-south1` (or `resume`) to stop and start the schedule.

## Step 7: what a failed check looks like

Before the deploy, the same image was run locally with Docker, as Cloud Run runs it, with a wrong `BOOKER_PASSWORD`. A call to `/run` answered (headers shortened):

```text
HTTP/1.1 200 OK
Content-Type: application/json

{"checks":3,"failed":1,"messagesSent":0,"deliveriesFailed":0,"isLeaseHeld":false}
```

- **200, not 500.** The status says whether the run completed. `"failed":1` says one check failed. So the Scheduler job stays green while your API is failing: Slack is where the failure shows.
- **`messagesSent`.** The Slack messages delivered. `deliveriesFailed` counts the alert messages of every channel kind that were not delivered. It was 0 because that test had no webhook. With `SLACK_WEBHOOK_URL` set, the message carries the same fields as the one in the [Cloudflare Workers guide](cloudflare-workers.md#step-8-what-a-failed-check-looks-like); on Cloud Run, its Runner field names Google Cloud Run and its report path is `gs://my-project-stainlex-monitor/reports/<time>.html`.
- **Nothing on stdout.** The container printed nothing for the failed check, so Cloud Logging shows only the 200 request. If an alert message is not delivered, `deliveriesFailed` in the response body counts it (Cloud Scheduler does not log the body) and the container writes one line per failure to stderr, which Cloud Logging keeps.

## Limits and cost of Cloud Run API monitoring

- **One run a minute at most,** and one run must finish within 300 seconds. It stops its checks after 185 seconds and its alerts after 245. The checks it did not reach are `notRun`: no failure, no alert, and due again on the next run, which starts with the checks that have waited longest. The answer counts them as `notRun`. Keep `timeoutSeconds` at 300, because the run counts on it.
- **Secrets are read when an instance starts.** After you add a secret version, deploy a new revision: run the script again.
- **Cost, from the live deploy's list prices (approximate, 2026-12-15).** Cloud Scheduler's first 3 jobs per billing account are free; about 43,000 Cloud Run calls a month, most under a second, fit Cloud Run's free tier; Secret Manager, Cloud Storage (one state write and one report a minute, and one more state write for every 15 seconds a run lasts, or three with a history) and Artifact Registry came to under about $1 a month together. The costs section of the [off-production guide](../../agents/monitor-off-production-cloud.md) lists the allowances with sources. Read Google Cloud's pricing pages before you rely on a figure.
- **Silence alerts nobody.** If the Scheduler job, the service or the billing account stops, nothing runs and nothing is sent. Add a daily heartbeat check, or an uptime check on the job from outside Google Cloud.

## Tear down

Every resource the script created, deleted in the live run:

```sh
$ gcloud scheduler jobs delete stainlex-monitor --project=my-project --location=asia-south1 --quiet
$ gcloud run services delete stainlex-monitor --project=my-project --region=asia-south1 --quiet
$ gcloud artifacts repositories delete stainlex --project=my-project --location=asia-south1 --quiet
$ gcloud storage rm -r gs://my-project-stainlex-monitor
$ gcloud secrets delete BOOKER_USERNAME --project=my-project --quiet
$ gcloud secrets delete BOOKER_PASSWORD --project=my-project --quiet
$ gcloud secrets delete HTTPBIN_USER --project=my-project --quiet
$ gcloud secrets delete HTTPBIN_PASSWORD --project=my-project --quiet
$ gcloud iam service-accounts delete stainlex-monitor-run@my-project.iam.gserviceaccount.com --project=my-project --quiet
$ gcloud iam service-accounts delete stainlex-monitor-scheduler@my-project.iam.gserviceaccount.com --project=my-project --quiet
```

Delete `SLACK_WEBHOOK_URL` the same way if you added it. The five enabled APIs can stay: an enabled API costs nothing. `gcloud auth configure-docker` also left a credential helper entry for `asia-south1-docker.pkg.dev` in your Docker config, which is harmless.

## FAQ

### How do I call a private Cloud Run service from Cloud Scheduler?

Give the Scheduler job a service account with the Cloud Run Invoker role on the service, and send an OIDC token whose audience is the service URL. The generated script does both.

### Should Cloud Scheduler retry a failed monitor run?

No. Keep the job's retries at 0, as the script does. A retry would run the failed checks again at once and report them twice.

### Why does the Scheduler job show success when a check fails?

`monitor serve` answers 200 when the run completes, failed checks included. The failure goes to Slack and the report. The job fails only when the run itself cannot complete.

## See also

- [`stainlex monitor serve`](../commands/monitor-serve.md) and [`stainlex monitor init`](../commands/monitor-init.md)
- [Cloudflare Workers cron API monitoring](cloudflare-workers.md)
- [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md)
