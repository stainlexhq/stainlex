# Runscope import report

Imported 2026-12-11 by stainlex __STAINLEX_VERSION__ from scripted-bucket/tests.json, environments/shared.json.

| Test | Steps | Converted | With changes | Manual | Unchanged % |
|---|---|---|---|---|---|
| collection-checks | 2 | 2 | 0 | 0 | 100.0% |
| dates-and-hashes | 2 | 2 | 0 | 0 | 100.0% |
| signed-request | 2 | 2 | 0 | 0 | 100.0% |

## Converted

- import settings: No cookies carry across steps, as in stainlex. — `/environments/0/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/0/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/0/verify_ssl`
- `collection-checks` step 0: "equal" is equals. — `/steps/0/assertions/0/comparison`
- `dates-and-hashes` step 0: "equal" is equals. — `/steps/0/assertions/0/comparison`
- `signed-request` step 0: "equal" is equals. — `/steps/0/assertions/0/comparison`
- `collection-checks` step 0: "response_status" is status. — `/steps/0/assertions/0/source`
- `dates-and-hashes` step 0: "response_status" is status. — `/steps/0/assertions/0/source`
- `signed-request` step 0: "response_status" is status. — `/steps/0/assertions/0/source`
- `collection-checks` step 0: The value "200" is written as the number 200. — `/steps/0/assertions/0/value`
- `dates-and-hashes` step 0: The value "200" is written as the number 200. — `/steps/0/assertions/0/value`
- `signed-request` step 0: The value "200" is written as the number 200. — `/steps/0/assertions/0/value`
- `dates-and-hashes` step 0: The script is copied verbatim. — `/steps/0/before_scripts/0`
- `signed-request` step 0: The script is copied verbatim. — `/steps/0/before_scripts/0`
- `signed-request` step 0: The body parses as JSON and is written as request.json; the bytes sent are the same. — `/steps/0/body`
- `signed-request` step 0: The header "Content-Type" is kept. — `/steps/0/headers/Content-Type`
- `dates-and-hashes` step 0: The header "X-Report-Key" is kept. — `/steps/0/headers/X-Report-Key`
- `signed-request` step 0: The header "X-Signature" is kept. — `/steps/0/headers/X-Signature`
- `collection-checks` step 0: The method is GET. — `/steps/0/method`
- `dates-and-hashes` step 0: The method is GET. — `/steps/0/method`
- `signed-request` step 0: The method is POST. — `/steps/0/method`
- `collection-checks` step 0: The note is kept as the step note. — `/steps/0/note`
- `dates-and-hashes` step 0: The note is kept as the step note. — `/steps/0/note`
- `signed-request` step 0: The note is kept as the step note. — `/steps/0/note`
- `collection-checks` step 0: The script is copied verbatim. — `/steps/0/scripts/0/value`
- `dates-and-hashes` step 0: The script is copied verbatim. — `/steps/0/scripts/0/value`
- `signed-request` step 0: The script is copied verbatim. — `/steps/0/scripts/0/value`
- `collection-checks` step 0: A request step is a request step. — `/steps/0/step_type`
- `dates-and-hashes` step 0: A request step is a request step. — `/steps/0/step_type`
- `signed-request` step 0: A request step is a request step. — `/steps/0/step_type`
- `collection-checks` step 0: The url is kept. — `/steps/0/url`
- `dates-and-hashes` step 0: The url is kept. — `/steps/0/url`
- `signed-request` step 0: The url is kept. — `/steps/0/url`
- `collection-checks` step 1: "equal" is equals. — `/steps/1/assertions/0/comparison`
- `dates-and-hashes` step 1: "equal" is equals. — `/steps/1/assertions/0/comparison`
- `signed-request` step 1: "equal" is equals. — `/steps/1/assertions/0/comparison`
- `collection-checks` step 1: "response_status" is status. — `/steps/1/assertions/0/source`
- `dates-and-hashes` step 1: "response_status" is status. — `/steps/1/assertions/0/source`
- `signed-request` step 1: "response_status" is status. — `/steps/1/assertions/0/source`
- `collection-checks` step 1: The value "200" is written as the number 200. — `/steps/1/assertions/0/value`
- `dates-and-hashes` step 1: The value "200" is written as the number 200. — `/steps/1/assertions/0/value`
- `signed-request` step 1: The value "200" is written as the number 200. — `/steps/1/assertions/0/value`
- `collection-checks` step 1: The script is copied verbatim. — `/steps/1/before_scripts/0`
- `collection-checks` step 1: The method is GET. — `/steps/1/method`
- `dates-and-hashes` step 1: The method is GET. — `/steps/1/method`
- `signed-request` step 1: The method is GET. — `/steps/1/method`
- `collection-checks` step 1: The note is kept as the step note. — `/steps/1/note`
- `dates-and-hashes` step 1: The note is kept as the step note. — `/steps/1/note`
- `signed-request` step 1: The note is kept as the step note. — `/steps/1/note`
- `signed-request` step 1: The script is copied verbatim. — `/steps/1/scripts/0/value`
- `collection-checks` step 1: A request step is a request step. — `/steps/1/step_type`
- `dates-and-hashes` step 1: A request step is a request step. — `/steps/1/step_type`
- `signed-request` step 1: A request step is a request step. — `/steps/1/step_type`
- `collection-checks` step 1: The url is kept. — `/steps/1/url`
- `dates-and-hashes` step 1: The url is kept. — `/steps/1/url`
- `signed-request` step 1: The url is kept. — `/steps/1/url`

## Converted with changes

- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/0/initial_variables`

## Needs attention

- `/environments/0/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/steps/0/scripts/before` (`dates-and-hashes` step 0): A secret-shaped value moved to {{env.RUNSCOPE_DATES_AND_HASHES_STEP_0_SCRIPTS_BEFORE}}. Set the environment variable RUNSCOPE_DATES_AND_HASHES_STEP_0_SCRIPTS_BEFORE where the check runs.
- `/steps/0/scripts/before` (`signed-request` step 0): A secret-shaped value moved to {{env.RUNSCOPE_SIGNED_REQUEST_STEP_0_SCRIPTS_BEFORE}}. Set the environment variable RUNSCOPE_SIGNED_REQUEST_STEP_0_SCRIPTS_BEFORE where the check runs.

## Markers written

- `signed-request.monitor.yml` line 42: `/environments/0/stop_on_failure`

## Subtest targets to import

None.

## Secrets moved to env

- `RUNSCOPE_DATES_AND_HASHES_STEP_0_SCRIPTS_BEFORE` at `/steps/0/scripts/before`
- `RUNSCOPE_SIGNED_REQUEST_STEP_0_SCRIPTS_BEFORE` at `/steps/0/scripts/before`

## Values kept as plain text — review

- `baseUrl` at `/environments/Shared/baseUrl`

## Engine note

Scripts run in Deno behind a Runscope-compatible shim, not on Runscope's V8 3.28 engine, so their behaviour can differ.
