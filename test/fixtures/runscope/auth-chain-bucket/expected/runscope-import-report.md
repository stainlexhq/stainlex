# Runscope import report

Imported 2026-12-11 by stainlex __STAINLEX_VERSION__ from auth-chain-bucket/tests.json, environments/production.json, environments/shared.json.

| Test | Steps | Converted | With changes | Manual | Unchanged % |
|---|---|---|---|---|---|
| basic-auth-admin | 3 | 3 | 0 | 0 | 100.0% |
| header-secrets | 4 | 4 | 0 | 0 | 100.0% |
| token-then-resource | 4 | 4 | 0 | 0 | 100.0% |

## Converted

- import settings: No cookies carry across steps, as in stainlex. — `/environments/0/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/0/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/0/verify_ssl`
- import settings: No cookies carry across steps, as in stainlex. — `/environments/1/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/1/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/1/verify_ssl`
- `basic-auth-admin` step 0: "equal" is equals. — `/steps/0/assertions/0/comparison`
- `header-secrets` step 0: "equal" is equals. — `/steps/0/assertions/0/comparison`
- `token-then-resource` step 0: "equal" is equals. — `/steps/0/assertions/0/comparison`
- `basic-auth-admin` step 0: "response_status" is status. — `/steps/0/assertions/0/source`
- `header-secrets` step 0: "response_status" is status. — `/steps/0/assertions/0/source`
- `token-then-resource` step 0: "response_status" is status. — `/steps/0/assertions/0/source`
- `basic-auth-admin` step 0: The value "200" is written as the number 200. — `/steps/0/assertions/0/value`
- `header-secrets` step 0: The value "200" is written as the number 200. — `/steps/0/assertions/0/value`
- `token-then-resource` step 0: The value "200" is written as the number 200. — `/steps/0/assertions/0/value`
- `header-secrets` step 0: The body parses as JSON and is written as request.json; the bytes sent are the same. — `/steps/0/body`
- `token-then-resource` step 0: The body parses as JSON and is written as request.json; the bytes sent are the same. — `/steps/0/body`
- `header-secrets` step 0: The header "Content-Type" is kept. — `/steps/0/headers/Content-Type`
- `token-then-resource` step 0: The header "Content-Type" is kept. — `/steps/0/headers/Content-Type`
- `basic-auth-admin` step 0: The method is GET. — `/steps/0/method`
- `header-secrets` step 0: The method is POST. — `/steps/0/method`
- `token-then-resource` step 0: The method is POST. — `/steps/0/method`
- `basic-auth-admin` step 0: The note is kept as the step note. — `/steps/0/note`
- `header-secrets` step 0: The note is kept as the step note. — `/steps/0/note`
- `token-then-resource` step 0: The note is kept as the step note. — `/steps/0/note`
- `basic-auth-admin` step 0: A request step is a request step. — `/steps/0/step_type`
- `header-secrets` step 0: A request step is a request step. — `/steps/0/step_type`
- `token-then-resource` step 0: A request step is a request step. — `/steps/0/step_type`
- `basic-auth-admin` step 0: The url is kept. — `/steps/0/url`
- `header-secrets` step 0: The url is kept. — `/steps/0/url`
- `token-then-resource` step 0: The url is kept. — `/steps/0/url`
- `header-secrets` step 0: The variable is used as {{accessToken}}. — `/steps/0/variables/0/name`
- `token-then-resource` step 0: The variable is used as {{accessToken}}. — `/steps/0/variables/0/name`
- `header-secrets` step 0: The property "access_token" is written as the JSONPath $.access_token. — `/steps/0/variables/0/property`
- `token-then-resource` step 0: The property "access_token" is written as the JSONPath $.access_token. — `/steps/0/variables/0/property`
- `header-secrets` step 0: The source "response_json" is from: json. — `/steps/0/variables/0/source`
- `token-then-resource` step 0: The source "response_json" is from: json. — `/steps/0/variables/0/source`
- `basic-auth-admin` step 1: "equal" is equals. — `/steps/1/assertions/0/comparison`
- `header-secrets` step 1: "equal" is equals. — `/steps/1/assertions/0/comparison`
- `token-then-resource` step 1: "equal" is equals. — `/steps/1/assertions/0/comparison`
- `basic-auth-admin` step 1: "response_status" is status. — `/steps/1/assertions/0/source`
- `header-secrets` step 1: "response_status" is status. — `/steps/1/assertions/0/source`
- `token-then-resource` step 1: "response_status" is status. — `/steps/1/assertions/0/source`
- `basic-auth-admin` step 1: The value "200" is written as the number 200. — `/steps/1/assertions/0/value`
- `header-secrets` step 1: The value "200" is written as the number 200. — `/steps/1/assertions/0/value`
- `token-then-resource` step 1: The value "200" is written as the number 200. — `/steps/1/assertions/0/value`
- `basic-auth-admin` step 1: "is_less_than_or_equal" is lessThanOrEqual. — `/steps/1/assertions/1/comparison`
- `token-then-resource` step 1: "equal" is equals. — `/steps/1/assertions/1/comparison`
- `token-then-resource` step 1: The property "id" is written as the JSONPath $.id. — `/steps/1/assertions/1/property`
- `basic-auth-admin` step 1: "response_time" is responseTime. — `/steps/1/assertions/1/source`
- `token-then-resource` step 1: "response_json" is json. — `/steps/1/assertions/1/source`
- `token-then-resource` step 1: The header "Authorization" is kept. — `/steps/1/headers/Authorization`
- `header-secrets` step 1: The header "X-Api-Key" is kept. — `/steps/1/headers/X-Api-Key`
- `basic-auth-admin` step 1: The method is GET. — `/steps/1/method`
- `header-secrets` step 1: The method is GET. — `/steps/1/method`
- `token-then-resource` step 1: The method is GET. — `/steps/1/method`
- `basic-auth-admin` step 1: The note is kept as the step note. — `/steps/1/note`
- `header-secrets` step 1: The note is kept as the step note. — `/steps/1/note`
- `token-then-resource` step 1: The note is kept as the step note. — `/steps/1/note`
- `basic-auth-admin` step 1: A request step is a request step. — `/steps/1/step_type`
- `header-secrets` step 1: A request step is a request step. — `/steps/1/step_type`
- `token-then-resource` step 1: A request step is a request step. — `/steps/1/step_type`
- `basic-auth-admin` step 1: The url is kept. — `/steps/1/url`
- `header-secrets` step 1: The url is kept. — `/steps/1/url`
- `token-then-resource` step 1: The url is kept. — `/steps/1/url`
- `token-then-resource` step 1: The variable is used as {{userId}}. — `/steps/1/variables/0/name`
- `token-then-resource` step 1: The property "id" is written as the JSONPath $.id. — `/steps/1/variables/0/property`
- `token-then-resource` step 1: The source "response_json" is from: json. — `/steps/1/variables/0/source`
- `basic-auth-admin` step 2: "equal" is equals. — `/steps/2/assertions/0/comparison`
- `header-secrets` step 2: "equal" is equals. — `/steps/2/assertions/0/comparison`
- `token-then-resource` step 2: "equal" is equals. — `/steps/2/assertions/0/comparison`
- `basic-auth-admin` step 2: "response_status" is status. — `/steps/2/assertions/0/source`
- `header-secrets` step 2: "response_status" is status. — `/steps/2/assertions/0/source`
- `token-then-resource` step 2: "response_status" is status. — `/steps/2/assertions/0/source`
- `basic-auth-admin` step 2: The value "401" is written as the number 401. — `/steps/2/assertions/0/value`
- `header-secrets` step 2: The value "200" is written as the number 200. — `/steps/2/assertions/0/value`
- `token-then-resource` step 2: The value "200" is written as the number 200. — `/steps/2/assertions/0/value`
- `header-secrets` step 2: The header "Authorization" is kept. — `/steps/2/headers/Authorization`
- `token-then-resource` step 2: The header "Authorization" is kept. — `/steps/2/headers/Authorization`
- `header-secrets` step 2: The header "X-Signature" is kept. — `/steps/2/headers/X-Signature`
- `basic-auth-admin` step 2: The method is GET. — `/steps/2/method`
- `header-secrets` step 2: The method is GET. — `/steps/2/method`
- `token-then-resource` step 2: The method is GET. — `/steps/2/method`
- `basic-auth-admin` step 2: The note is kept as the step note. — `/steps/2/note`
- `header-secrets` step 2: The note is kept as the step note. — `/steps/2/note`
- `token-then-resource` step 2: The note is kept as the step note. — `/steps/2/note`
- `basic-auth-admin` step 2: A request step is a request step. — `/steps/2/step_type`
- `header-secrets` step 2: A request step is a request step. — `/steps/2/step_type`
- `token-then-resource` step 2: A request step is a request step. — `/steps/2/step_type`
- `basic-auth-admin` step 2: The url is kept. — `/steps/2/url`
- `header-secrets` step 2: The url is kept. — `/steps/2/url`
- `token-then-resource` step 2: The url is kept. — `/steps/2/url`
- `header-secrets` step 3: "equal" is equals. — `/steps/3/assertions/0/comparison`
- `token-then-resource` step 3: "equal" is equals. — `/steps/3/assertions/0/comparison`
- `header-secrets` step 3: "response_status" is status. — `/steps/3/assertions/0/source`
- `token-then-resource` step 3: "response_status" is status. — `/steps/3/assertions/0/source`
- `header-secrets` step 3: The value "200" is written as the number 200. — `/steps/3/assertions/0/value`
- `token-then-resource` step 3: The value "200" is written as the number 200. — `/steps/3/assertions/0/value`
- `token-then-resource` step 3: The body is not JSON and is written as request.text; the check file has no body key. — `/steps/3/body`
- `header-secrets` step 3: The header "Authorization" is kept. — `/steps/3/headers/Authorization`
- `token-then-resource` step 3: The header "Authorization" is kept. — `/steps/3/headers/Authorization`
- `token-then-resource` step 3: The header "Content-Type" is kept. — `/steps/3/headers/Content-Type`
- `header-secrets` step 3: The method is GET. — `/steps/3/method`
- `token-then-resource` step 3: The method is POST. — `/steps/3/method`
- `header-secrets` step 3: The note is kept as the step note. — `/steps/3/note`
- `token-then-resource` step 3: The note is kept as the step note. — `/steps/3/note`
- `header-secrets` step 3: A request step is a request step. — `/steps/3/step_type`
- `token-then-resource` step 3: A request step is a request step. — `/steps/3/step_type`
- `header-secrets` step 3: The url is kept. — `/steps/3/url`
- `token-then-resource` step 3: The url is kept. — `/steps/3/url`

## Converted with changes

- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/0/initial_variables`
- import settings: The shared environment "Shared" is merged under this one; this one's values win. — `/environments/0/parent_environment_id`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/1/initial_variables`

## Needs attention

- `/environments/0/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/1/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/Production/variables/clientSecret`: A secret-shaped value moved to {{env.RUNSCOPE_CLIENT_SECRET}}. Set the environment variable RUNSCOPE_CLIENT_SECRET where the check runs.
- `/steps/0/auth` (`basic-auth-admin` step 0): Basic auth becomes an Authorization header reading {{env.RUNSCOPE_BASIC_AUTH_ADMIN_STEP_0_BASIC_AUTH}}; the username and password are never copied. Set RUNSCOPE_BASIC_AUTH_ADMIN_STEP_0_BASIC_AUTH to the base64 of the Runscope username and password joined by a colon.
- `/steps/0/request/json/client_secret` (`header-secrets` step 0): A secret-shaped value moved to {{env.RUNSCOPE_CLIENT_SECRET_4}}. Set the environment variable RUNSCOPE_CLIENT_SECRET_4 where the check runs.
- `/steps/0/request/json/client_secret` (`token-then-resource` step 0): A secret-shaped value moved to {{env.RUNSCOPE_CLIENT_SECRET_2}}. Set the environment variable RUNSCOPE_CLIENT_SECRET_2 where the check runs.
- `/steps/1/auth` (`basic-auth-admin` step 1): Basic auth becomes an Authorization header reading {{env.RUNSCOPE_BASIC_AUTH_ADMIN_STEP_1_BASIC_AUTH}}; the username and password are never copied. Set RUNSCOPE_BASIC_AUTH_ADMIN_STEP_1_BASIC_AUTH to the base64 of the Runscope username and password joined by a colon.
- `/steps/1/request/headers/X-Api-Key` (`header-secrets` step 1): A secret-shaped value moved to {{env.RUNSCOPE_X_API_KEY}}. Set the environment variable RUNSCOPE_X_API_KEY where the check runs.
- `/steps/2/request/headers/Authorization` (`header-secrets` step 2): A secret-shaped value moved to {{env.RUNSCOPE_AUTHORIZATION}}. Set the environment variable RUNSCOPE_AUTHORIZATION where the check runs.
- `/steps/2/request/headers/X-Signature` (`header-secrets` step 2): A secret-shaped value moved to {{env.RUNSCOPE_X_SIGNATURE}}. Set the environment variable RUNSCOPE_X_SIGNATURE where the check runs.
- `/steps/3/request/text` (`token-then-resource` step 3): A secret-shaped value moved to {{env.RUNSCOPE_CLIENT_SECRET_3}}. Set the environment variable RUNSCOPE_CLIENT_SECRET_3 where the check runs.

## Markers written

- `token-then-resource.monitor.yml` line 65: `/environments/0/stop_on_failure`
- `token-then-resource.monitor.yml` line 70: `/environments/1/stop_on_failure`

## Subtest targets to import

None.

## Secrets moved to env

- `RUNSCOPE_AUTHORIZATION` at `/steps/2/request/headers/Authorization`
- `RUNSCOPE_CLIENT_SECRET_2` at `/steps/0/request/json/client_secret`
- `RUNSCOPE_CLIENT_SECRET_3` at `/steps/3/request/text`
- `RUNSCOPE_CLIENT_SECRET_4` at `/steps/0/request/json/client_secret`
- `RUNSCOPE_CLIENT_SECRET` at `/environments/Production/variables/clientSecret`
- `RUNSCOPE_X_API_KEY` at `/steps/1/request/headers/X-Api-Key`
- `RUNSCOPE_X_SIGNATURE` at `/steps/2/request/headers/X-Signature`

## Values kept as plain text — review

- `Content-Type` at `/steps/3/request/headers/Content-Type`
- `baseUrl` at `/environments/Production/baseUrl`
- `baseUrl` at `/environments/Shared/baseUrl`

## Engine note

Scripts run in Deno behind a Runscope-compatible shim, not on Runscope's V8 3.28 engine, so their behaviour can differ.
