#!/usr/bin/env bash
# Deploys the scheduled monitors to Google Cloud Run (F48, M16). Written by `stainlex monitor init --target
# gcp-cloud-run` (stainlex __STAINLEX_VERSION__) to `deploy-cloud-run.sh`; edit it freely, `init` never overwrites it.
#
# Run it from the directory that holds `monitors/`, `service.yaml` and `Dockerfile.cloud-run`, signed in with
# `gcloud auth login`, with docker running. It pulls the published `stainlex-monitor` image that Dockerfile.cloud-run
# names, never building it from source, adds your checks on top and pushes the result. The project needs the Cloud
# Run, Cloud Scheduler, Secret Manager, Artifact Registry and Cloud Storage APIs enabled.
# You run it with your own credentials; stainlex never runs it, holds a credential or hosts a runner.
#
# Each environment name the checks read is a Secret Manager secret of the same name (a secret id may hold letters,
# digits, `_` and `-`). To store a value, export the variable of that name in your shell before running the script:
# it is piped to Secret Manager and never printed. Leave it unset to keep the stored version. The service refuses to
# start while a secret has no version.
#
# UNCONFIRMED, not pinned to a provider page (raw 12):
# - G17: that `roles/storage.objectUser` carries every permission the state, report and history stores use (read,
#   write, delete, list objects), and the `gcloud storage buckets create` and `add-iam-policy-binding` flags.
# - G19: `--attempt-deadline` (named by raw 12 G19; its `300s` spelling and Cloud Scheduler's HTTP maximum are not
#   pinned), `gcloud scheduler jobs update http` taking the flags of `create http`, `--time-zone`, the Secret Manager
#   `secrets create` and `versions add` flags, and `gcloud run services replace`.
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
STAINLEX_MONITOR_DEPLOY_IMAGE="${STAINLEX_MONITOR_DEPLOY_REGION}-docker.pkg.dev/${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}/${STAINLEX_MONITOR_DEPLOY_REPOSITORY}/${STAINLEX_MONITOR_DEPLOY_SERVICE}:__STAINLEX_VERSION__"

# Creates a secret when it does not exist and, when a value is given, stores it as a new version. The value goes to
# gcloud on stdin and is never printed.
ensure_secret() {
  STAINLEX_MONITOR_DEPLOY_SECRET_ID="$1"
  STAINLEX_MONITOR_DEPLOY_SECRET_VALUE="$2"
  if ! gcloud secrets describe "${STAINLEX_MONITOR_DEPLOY_SECRET_ID}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" >/dev/null 2>&1; then
    gcloud secrets create "${STAINLEX_MONITOR_DEPLOY_SECRET_ID}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --replication-policy=automatic
  fi
  if [ -n "${STAINLEX_MONITOR_DEPLOY_SECRET_VALUE}" ]; then
    printf '%s' "${STAINLEX_MONITOR_DEPLOY_SECRET_VALUE}" | gcloud secrets versions add "${STAINLEX_MONITOR_DEPLOY_SECRET_ID}" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" --data-file=-
  fi
}

# Runs a command up to five times, five seconds apart: a service account or secret created a moment ago may not be
# visible to IAM yet, so its first binding can fail (eventual consistency).
retry() {
  STAINLEX_MONITOR_DEPLOY_ATTEMPT=1
  until "$@"; do
    if [ "${STAINLEX_MONITOR_DEPLOY_ATTEMPT}" -ge 5 ]; then
      return 1
    fi
    STAINLEX_MONITOR_DEPLOY_ATTEMPT=$((STAINLEX_MONITOR_DEPLOY_ATTEMPT + 1))
    sleep 5
  done
}

# Creates a service account when it does not exist.
ensure_service_account() {
  if ! gcloud iam service-accounts describe "$1@${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}.iam.gserviceaccount.com" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$1" --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}"
  fi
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
# Optional: to keep the run history in a bucket of its own, such as one several locations share, set
# STAINLEX_MONITOR_HISTORY in service.yaml to gs://<that bucket>/<prefix> and grant the run account the same object
# role on it (the history reads, writes, lists and deletes objects, nothing more):
# retry gcloud storage buckets add-iam-policy-binding "gs://REPLACE-WITH-THE-HISTORY-BUCKET" \
#   --member="serviceAccount:${STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_EMAIL}" --role=roles/storage.objectUser

# __ENVIRONMENT_NAMES_BEGIN__
ensure_secret __ENVIRONMENT_NAME__ "${__ENVIRONMENT_NAME__:-}"
retry gcloud secrets add-iam-policy-binding __ENVIRONMENT_NAME__ --project="${STAINLEX_MONITOR_DEPLOY_PROJECT_ID}" \
  --member="serviceAccount:${STAINLEX_MONITOR_DEPLOY_RUN_ACCOUNT_EMAIL}" --role=roles/secretmanager.secretAccessor
# __ENVIRONMENT_NAMES_END__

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
