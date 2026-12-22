# Runscope import report

Imported 2026-12-11 by stainlex __STAINLEX_VERSION__ from coverage-bucket/tests.json, environments/integrations-historical.json, environments/integrations-incident.json, environments/integrations-slack.json, environments/notify-all-runs.json, environments/notify-consecutive.json, environments/notify-failures.json, environments/notify-recovered.json, environments/production.json, environments/shared.json, coverage-bucket/schedules.json.

| Test | Steps | Converted | With changes | Manual | Unchanged % |
|---|---|---|---|---|---|
| assertions-and-extractions | 3 | 2 | 0 | 1 | 66.7% |
| auth-body-flags | 10 | 5 | 1 | 4 | 50.0% |
| every-step-type | 9 | 3 | 0 | 6 | 33.3% |

## Converted

- import settings: No cookies carry across steps, as in stainlex. — `/environments/0/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/0/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/0/verify_ssl`
- import settings: No cookies carry across steps, as in stainlex. — `/environments/1/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/1/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/1/verify_ssl`
- import settings: No cookies carry across steps, as in stainlex. — `/environments/2/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/2/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/2/verify_ssl`
- import settings: No cookies carry across steps, as in stainlex. — `/environments/3/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/3/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/3/verify_ssl`
- import settings: No cookies carry across steps, as in stainlex. — `/environments/4/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/4/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/4/verify_ssl`
- import settings: No cookies carry across steps, as in stainlex. — `/environments/5/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/5/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/5/verify_ssl`
- import settings: No cookies carry across steps, as in stainlex. — `/environments/6/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/6/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/6/verify_ssl`
- import settings: The header "X-Api-Key" is kept. — `/environments/7/headers/X-Api-Key`
- import settings: No cookies carry across steps, as in stainlex. — `/environments/8/preserve_cookies`
- import settings: No retry: retries stays 0. — `/environments/8/retry_on_failure`
- import settings: TLS certificates are verified, as stainlex always does. — `/environments/8/verify_ssl`
- import settings: The schedule's environment becomes environment: Production. — `/schedules/0/environment_id`
- import settings: The schedule's environment becomes environment: Production. — `/schedules/1/environment_id`
- import settings: The schedule's environment becomes environment: Production. — `/schedules/2/environment_id`
- import settings: The schedule's environment becomes environment: Production. — `/schedules/3/environment_id`
- import settings: The cron schedule is kept; both read it in UTC. — `/schedules/4/cron`
- import settings: The schedule's environment becomes environment: Production. — `/schedules/4/environment_id`
- `assertions-and-extractions` step 0: "equal" is equals. — `/steps/0/assertions/0/comparison`
- `every-step-type` step 0: "equal" is equals. — `/steps/0/assertions/0/comparison`
- `assertions-and-extractions` step 0: "response_status" is status. — `/steps/0/assertions/0/source`
- `every-step-type` step 0: "response_status" is status. — `/steps/0/assertions/0/source`
- `assertions-and-extractions` step 0: The value "200" is written as the number 200. — `/steps/0/assertions/0/value`
- `every-step-type` step 0: The value "200" is written as the number 200. — `/steps/0/assertions/0/value`
- `assertions-and-extractions` step 0: "equal_number" is equals. — `/steps/0/assertions/1/comparison`
- `assertions-and-extractions` step 0: "response_status" is status. — `/steps/0/assertions/1/source`
- `assertions-and-extractions` step 0: "contains" is contains. — `/steps/0/assertions/10/comparison`
- `assertions-and-extractions` step 0: The property "name" is written as the JSONPath $.name. — `/steps/0/assertions/10/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/10/source`
- `assertions-and-extractions` step 0: The property "name" is written as the JSONPath $.name. — `/steps/0/assertions/11/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/11/source`
- `assertions-and-extractions` step 0: The property "owner" is written as the JSONPath $.owner. — `/steps/0/assertions/12/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/12/source`
- `assertions-and-extractions` step 0: "has_value" is hasValue. — `/steps/0/assertions/13/comparison`
- `assertions-and-extractions` step 0: The property "tags" is written as the JSONPath $.tags. — `/steps/0/assertions/13/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/13/source`
- `assertions-and-extractions` step 0: The property "deleted" is written as the JSONPath $.deleted. — `/steps/0/assertions/14/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/14/source`
- `assertions-and-extractions` step 0: "is_a_number" is isNumber. — `/steps/0/assertions/15/comparison`
- `assertions-and-extractions` step 0: The property "count" is written as the JSONPath $.count. — `/steps/0/assertions/15/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/15/source`
- `assertions-and-extractions` step 0: "equal" is equals. — `/steps/0/assertions/16/comparison`
- `assertions-and-extractions` step 0: The header name "content-type" is kept. — `/steps/0/assertions/16/property`
- `assertions-and-extractions` step 0: "is_less_than" is lessThan. — `/steps/0/assertions/17/comparison`
- `assertions-and-extractions` step 0: "is_less_than_or_equal" is lessThanOrEqual. — `/steps/0/assertions/2/comparison`
- `assertions-and-extractions` step 0: "response_time" is responseTime. — `/steps/0/assertions/2/source`
- `assertions-and-extractions` step 0: "is_less_than" is lessThan. — `/steps/0/assertions/3/comparison`
- `assertions-and-extractions` step 0: "response_time" is responseTime. — `/steps/0/assertions/3/source`
- `assertions-and-extractions` step 0: "response_time" is responseTime. — `/steps/0/assertions/4/source`
- `assertions-and-extractions` step 0: "response_time" is responseTime. — `/steps/0/assertions/5/source`
- `assertions-and-extractions` step 0: "equal" is equals. — `/steps/0/assertions/6/comparison`
- `assertions-and-extractions` step 0: The property "name" is written as the JSONPath $.name. — `/steps/0/assertions/6/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/6/source`
- `assertions-and-extractions` step 0: "not_equal" is notEquals. — `/steps/0/assertions/7/comparison`
- `assertions-and-extractions` step 0: The property "name" is written as the JSONPath $.name. — `/steps/0/assertions/7/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/7/source`
- `assertions-and-extractions` step 0: The property "empty" is written as the JSONPath $.empty. — `/steps/0/assertions/8/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/8/source`
- `assertions-and-extractions` step 0: The property "name" is written as the JSONPath $.name. — `/steps/0/assertions/9/property`
- `assertions-and-extractions` step 0: "response_json" is json. — `/steps/0/assertions/9/source`
- `assertions-and-extractions` step 0: The method is GET. — `/steps/0/method`
- `auth-body-flags` step 0: The method is GET. — `/steps/0/method`
- `every-step-type` step 0: The method is GET. — `/steps/0/method`
- `assertions-and-extractions` step 0: The note is kept as the step note. — `/steps/0/note`
- `auth-body-flags` step 0: The note is kept as the step note. — `/steps/0/note`
- `every-step-type` step 0: The note is kept as the step note. — `/steps/0/note`
- `assertions-and-extractions` step 0: A request step is a request step. — `/steps/0/step_type`
- `auth-body-flags` step 0: A request step is a request step. — `/steps/0/step_type`
- `every-step-type` step 0: A request step is a request step. — `/steps/0/step_type`
- `assertions-and-extractions` step 0: The url is kept. — `/steps/0/url`
- `auth-body-flags` step 0: The url is kept. — `/steps/0/url`
- `every-step-type` step 0: The url is kept. — `/steps/0/url`
- `assertions-and-extractions` step 0: The variable is used as {{ownerId}}. — `/steps/0/variables/0/name`
- `assertions-and-extractions` step 0: The property "owner.id" is written as the JSONPath $.owner.id. — `/steps/0/variables/0/property`
- `assertions-and-extractions` step 0: The source "response_json" is from: json. — `/steps/0/variables/0/source`
- `assertions-and-extractions` step 0: The variable is used as {{requestId}}. — `/steps/0/variables/1/name`
- `assertions-and-extractions` step 0: The header name "x-request-id" is kept. — `/steps/0/variables/1/property`
- `assertions-and-extractions` step 0: The variable is used as {{lastStatus}}. — `/steps/0/variables/2/name`
- `assertions-and-extractions` step 1: "contains" is contains. — `/steps/1/assertions/0/comparison`
- `assertions-and-extractions` step 1: "response_text" is text. — `/steps/1/assertions/0/source`
- `every-step-type` step 1: The pause is written as 5s, the same wait. Runscope's limit is 1 to 180 s in the guide and 1 to 120 s in the API reference; stainlex accepts 1 to 180 s. — `/steps/1/duration`
- `assertions-and-extractions` step 1: The method is GET. — `/steps/1/method`
- `auth-body-flags` step 1: The method is GET. — `/steps/1/method`
- `assertions-and-extractions` step 1: The note is kept as the step note. — `/steps/1/note`
- `auth-body-flags` step 1: The note is kept as the step note. — `/steps/1/note`
- `every-step-type` step 1: The note is kept as the step note. — `/steps/1/note`
- `assertions-and-extractions` step 1: A request step is a request step. — `/steps/1/step_type`
- `auth-body-flags` step 1: A request step is a request step. — `/steps/1/step_type`
- `assertions-and-extractions` step 1: The url is kept. — `/steps/1/url`
- `auth-body-flags` step 1: The url is kept. — `/steps/1/url`
- `assertions-and-extractions` step 2: "equal" is equals. — `/steps/2/assertions/0/comparison`
- `every-step-type` step 2: "equal" is equals. — `/steps/2/comparison`
- `assertions-and-extractions` step 2: The method is GET. — `/steps/2/method`
- `auth-body-flags` step 2: The method is GET. — `/steps/2/method`
- `assertions-and-extractions` step 2: The note is kept as the step note. — `/steps/2/note`
- `auth-body-flags` step 2: The note is kept as the step note. — `/steps/2/note`
- `every-step-type` step 2: The note is kept as the step note. — `/steps/2/note`
- `assertions-and-extractions` step 2: A request step is a request step. — `/steps/2/step_type`
- `auth-body-flags` step 2: A request step is a request step. — `/steps/2/step_type`
- `every-step-type` step 2: A condition step is a condition block: its steps run only when the comparison holds. — `/steps/2/step_type`
- `every-step-type` step 2: "equal" is equals. — `/steps/2/steps/0/assertions/0/comparison`
- `every-step-type` step 2: "response_status" is status. — `/steps/2/steps/0/assertions/0/source`
- `every-step-type` step 2: The value "200" is written as the number 200. — `/steps/2/steps/0/assertions/0/value`
- `every-step-type` step 2: The method is GET. — `/steps/2/steps/0/method`
- `every-step-type` step 2: A request step is a request step. — `/steps/2/steps/0/step_type`
- `every-step-type` step 2: The url is kept. — `/steps/2/steps/0/url`
- `every-step-type` step 2: The pause is written as 2s, the same wait. Runscope's limit is 1 to 180 s in the guide and 1 to 120 s in the API reference; stainlex accepts 1 to 180 s. — `/steps/2/steps/1/duration`
- `assertions-and-extractions` step 2: The url is kept. — `/steps/2/url`
- `auth-body-flags` step 2: The url is kept. — `/steps/2/url`
- `auth-body-flags` step 3: The method is GET. — `/steps/3/method`
- `auth-body-flags` step 3: The note is kept as the step note. — `/steps/3/note`
- `auth-body-flags` step 3: A request step is a request step. — `/steps/3/step_type`
- `auth-body-flags` step 3: The url is kept. — `/steps/3/url`
- `auth-body-flags` step 4: The body parses as JSON and is written as request.json; the bytes sent are the same. — `/steps/4/body`
- `auth-body-flags` step 4: The header "Authorization" is kept. — `/steps/4/headers/Authorization`
- `auth-body-flags` step 4: The header "Content-Type" is kept. — `/steps/4/headers/Content-Type`
- `auth-body-flags` step 4: The method is POST. — `/steps/4/method`
- `auth-body-flags` step 4: The note is kept as the step note. — `/steps/4/note`
- `auth-body-flags` step 4: A request step is a request step. — `/steps/4/step_type`
- `auth-body-flags` step 4: The url is kept. — `/steps/4/url`
- `auth-body-flags` step 5: The method is POST. — `/steps/5/method`
- `auth-body-flags` step 5: The note is kept as the step note. — `/steps/5/note`
- `auth-body-flags` step 5: A request step is a request step. — `/steps/5/step_type`
- `auth-body-flags` step 5: The url is kept. — `/steps/5/url`
- `auth-body-flags` step 6: The method is POST. — `/steps/6/method`
- `auth-body-flags` step 6: The note is kept as the step note. — `/steps/6/note`
- `auth-body-flags` step 6: A request step is a request step. — `/steps/6/step_type`
- `auth-body-flags` step 6: The url is kept. — `/steps/6/url`
- `auth-body-flags` step 7: The method is GET. — `/steps/7/method`
- `auth-body-flags` step 7: The note is kept as the step note. — `/steps/7/note`
- `auth-body-flags` step 7: A request step is a request step. — `/steps/7/step_type`
- `auth-body-flags` step 7: The url is kept. — `/steps/7/url`
- `auth-body-flags` step 8: The method is GET. — `/steps/8/method`
- `auth-body-flags` step 8: The note is kept as the step note. — `/steps/8/note`
- `auth-body-flags` step 8: A request step is a request step. — `/steps/8/step_type`
- `auth-body-flags` step 8: The url is kept. — `/steps/8/url`
- `auth-body-flags` step 9: The script is copied verbatim. — `/steps/9/before_scripts/0`
- `auth-body-flags` step 9: The method is GET. — `/steps/9/method`
- `auth-body-flags` step 9: The note is kept as the step note. — `/steps/9/note`
- `auth-body-flags` step 9: The script is copied verbatim. — `/steps/9/scripts/0/value`
- `auth-body-flags` step 9: A request step is a request step. — `/steps/9/step_type`
- `auth-body-flags` step 9: The url is kept. — `/steps/9/url`

## Converted with changes

- import settings: The alert channel "integrations-incident-pagerduty" is not written: no written check runs in the environment that sets it. — `/channels/integrations-incident-pagerduty`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/0/initial_variables`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/1/initial_variables`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/2/initial_variables`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/3/initial_variables`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/4/initial_variables`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/5/initial_variables`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/6/initial_variables`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/7/initial_variables`
- import settings: The shared environment "Shared" is merged under this one; this one's values win. — `/environments/7/parent_environment_id`
- import settings: 1 variable(s) are written to environments.yml; a secret-shaped value moves to {{env.NAME}} (shape:environment.initial_variables is UNCONFIRMED). — `/environments/8/initial_variables`
- `auth-body-flags` step 6: The part is written as a text part; file upload content is UNCONFIRMED. — `/steps/6/multipart_form/0`

## Needs attention

- `/environments/0/integrations/0`: The datadog integration (integration.type:datadog is UNCONFIRMED) is not converted: Datadog is a historical integration and is not converted. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/0/integrations/1`: The splunk-on-call integration (integration.type:splunk-on-call is UNCONFIRMED) is not converted: Splunk On-Call is a historical integration and is not converted. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/0/integrations/2`: The hipchat integration (integration.type:hipchat is UNCONFIRMED) is not converted: Whether HipChat still exists is UNCONFIRMED; it is not converted. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/0/integrations/3`: The newrelic integration (integration.type:newrelic is UNCONFIRMED) is not converted: Whether New Relic still exists is UNCONFIRMED; it is not converted. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/0/integrations/4`: The jira integration (integration.type:jira is UNCONFIRMED) is not converted: Whether Jira still exists is UNCONFIRMED; it is not converted. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/0/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/1/integrations/0`: The PagerDuty integration (integration.type:pagerduty and its fields are UNCONFIRMED, G7) becomes the PagerDuty channel "integrations-incident-pagerduty", written only when a written check runs in this environment (else it is reported as not written), reading its routing key from {{env.RUNSCOPE_INTEGRATIONS_INCIDENT_PAGERDUTY_ROUTING_KEY}}; no key is copied. An incident opens when a check changes to failing and resolves when it recovers. If the channel is written, set RUNSCOPE_INTEGRATIONS_INCIDENT_PAGERDUTY_ROUTING_KEY to the Events API v2 integration's routing key. Confirm the name against a real Runscope export.
- `/environments/1/integrations/1`: The victorops integration (integration.type:victorops is UNCONFIRMED) is not converted: VictorOps is a later phase. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/1/integrations/2`: The opsgenie integration (integration.type:opsgenie is UNCONFIRMED) is not converted: OpsGenie is a later phase. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/1/integrations/3`: The servicenow integration (integration.type:servicenow is UNCONFIRMED) is not converted: ServiceNow is a later phase. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/1/integrations/4`: The msteams integration (integration.type:msteams is UNCONFIRMED) is not converted: Microsoft Teams (Preview) is a later phase. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/1/integrations/5`: The grove integration (integration.type:grove is UNCONFIRMED) is not converted: Grove is not converted. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/1/integrations/6`: The zapier integration (integration.type:zapier is UNCONFIRMED) is not converted: Zapier is not converted. Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.
- `/environments/1/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/2/integrations/0`: The Slack integration (integration.type:slack is UNCONFIRMED) becomes the check's Slack route, reading {{env.RUNSCOPE_SLACK_WEBHOOK}}; the webhook URL is never copied. Runscope's message content is UNCONFIRMED and stainlex posts its own. Set RUNSCOPE_SLACK_WEBHOOK to the Slack incoming webhook URL. Confirm the name against a real Runscope export.
- `/environments/2/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/3/emails`: No email recipient is in the export (emails.recipients is UNCONFIRMED, G7), so no email channel is written. Add an email channel to config.yml by hand, or keep the email alert in Runscope.
- `/environments/3/emails/notify_on`: The email trigger "all" (emails.notify_on:all is UNCONFIRMED) becomes notify: every-run on the Slack route. Confirm the name against a real Runscope export.
- `/environments/3/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/4/emails`: No email recipient is in the export (emails.recipients is UNCONFIRMED, G7), so no email channel is written. Add an email channel to config.yml by hand, or keep the email alert in Runscope.
- `/environments/4/emails/notify_on`: The email trigger "threshold" (emails.notify_on:threshold is UNCONFIRMED), N consecutive failures at one location, is not converted: failure thresholds are a later phase. Choose notify: every-run or failures by hand.
- `/environments/4/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/5/emails`: No email recipient is in the export (emails.recipients is UNCONFIRMED, G7), so no email channel is written. Add an email channel to config.yml by hand, or keep the email alert in Runscope.
- `/environments/5/emails/notify_on`: The email trigger "failures" (emails.notify_on:failures is UNCONFIRMED) becomes notify: failures on the Slack route. Confirm the name against a real Runscope export.
- `/environments/5/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/6/emails`: No email recipient is in the export (emails.recipients is UNCONFIRMED, G7), so no email channel is written. Add an email channel to config.yml by hand, or keep the email alert in Runscope.
- `/environments/6/emails/notify_on`: The email trigger "recovered" (emails.notify_on:recovered is UNCONFIRMED) becomes the recovered line stainlex posts to the Slack route. Confirm the name against a real Runscope export.
- `/environments/6/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/7/auth`: Basic auth becomes an Authorization header reading {{env.RUNSCOPE_PRODUCTION_BASIC_AUTH}}; the username and password are never copied. Set RUNSCOPE_PRODUCTION_BASIC_AUTH to the base64 of the Runscope username and password joined by a colon.
- `/environments/7/client_certificate`: A client certificate is not supported in phase 1; it is a secret and is never copied (shape:environment.client_certificate is UNCONFIRMED). Keep the test in Runscope until stainlex supports client certificates.
- `/environments/7/post_response_scripts/0`: The script is copied verbatim. Runscope runs an environment script once before the first step, and a pre-request or post-response script around every request; their order against step scripts is UNCONFIRMED (runscope-mapping section 6). Here the script is copied to the step it is mapped with.
- `/environments/7/pre_request_scripts/0`: The script is copied verbatim. Runscope runs an environment script once before the first step, and a pre-request or post-response script around every request; their order against step scripts is UNCONFIRMED (runscope-mapping section 6). Here the script is copied to the step it is mapped with.
- `/environments/7/preserve_cookies`: preserve_cookies is true and stainlex carries no cookies across steps. Extract the Set-Cookie header and send it as a Cookie header in later steps.
- `/environments/7/regions`: The regions us1, eu1 are not converted: a check runs from one location, where it is run. Multi-region is a later phase. Run the check where you want it to run from, in CI or the daemon.
- `/environments/7/remote_agents`: 1 remote agent(s) are not converted (shape:environment.remote_agents is UNCONFIRMED). Run the stainlex daemon in the same network as the agent.
- `/environments/7/retry_on_failure`: retry_on_failure becomes retries: 1; a failed run is retried once from step 1, 1 000 ms later. Runscope's retry count and delay are UNCONFIRMED. Confirm the name against a real Runscope export.
- `/environments/7/script`: The script is copied verbatim. Runscope runs an environment script once before the first step, and a pre-request or post-response script around every request; their order against step scripts is UNCONFIRMED (runscope-mapping section 6). Here the script is copied to the step it is mapped with.
- `/environments/7/stop_on_failure`: stop_on_failure is true; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/7/verify_ssl`: verify_ssl is false and stainlex has no option to skip TLS verification. Give the host a valid certificate.
- `/environments/7/webhooks/0`: The webhook URL (shape:environment.webhooks is UNCONFIRMED) becomes the webhook channel "production-webhook", written only when a written check runs in this environment (else it is reported as not written): the URL is never copied, and the payload differs from Runscope's (a Standard Webhooks signed JSON event, sent when a check changes to failing and when it recovers). If the channel is written, set RUNSCOPE_PRODUCTION_WEBHOOK_URL to the webhook URL and RUNSCOPE_PRODUCTION_WEBHOOK_SECRET to a signing secret you choose; the receiver verifies the signature with it. Confirm the name against a real Runscope export.
- `/environments/8/script_library`: The environment has uploaded script libraries (shape:environment.script_library is UNCONFIRMED). The importer cannot fetch code it was not given. Copy the library code into the scripts that use it, or rewrite them without it.
- `/environments/8/stop_on_failure`: stop_on_failure is false; its Runscope behaviour is UNCONFIRMED. stainlex always ends an attempt at the first failed step. Check the step order still makes sense when the first failed step ends the run.
- `/environments/Production/headers/X-Api-Key`: A secret-shaped value moved to {{env.RUNSCOPE_API_KEY}}. Set the environment variable RUNSCOPE_API_KEY where the check runs.
- `/environments/Production/variables/apiKey`: A secret-shaped value moved to {{env.RUNSCOPE_API_KEY}}. Set the environment variable RUNSCOPE_API_KEY where the check runs.
- `/schedules/0/interval`: 30 s rounds up to every: 1m: stainlex schedules whole minutes (shape:schedule.interval is UNCONFIRMED). Confirm the name against a real Runscope export.
- `/schedules/1`: The schedule is not written: a check takes one schedule, and an earlier one was taken. Copy the check file with this schedule, or drop the schedule.
- `/schedules/1/interval`: The interval "1m" is every: 1m (shape:schedule.interval is UNCONFIRMED). Confirm the name against a real Runscope export.
- `/schedules/2`: The schedule is not written: a check takes one schedule, and an earlier one was taken. Copy the check file with this schedule, or drop the schedule.
- `/schedules/2/interval`: The interval "1h" is every: 1h (shape:schedule.interval is UNCONFIRMED). Confirm the name against a real Runscope export.
- `/schedules/3`: The schedule is not written: a check takes one schedule, and an earlier one was taken. Copy the check file with this schedule, or drop the schedule.
- `/schedules/3/interval`: The interval "1w" becomes cron "0 0 * * 0" (UTC); Runscope's anchor day and time and the spelling are UNCONFIRMED (shape:schedule.interval). Set the cron to the day and time the test ran in Runscope.
- `/schedules/4`: The schedule is not written: a check takes one schedule, and an earlier one was taken. Copy the check file with this schedule, or drop the schedule.
- `/steps/0/assertions/11/comparison` (`assertions-and-extractions` step 0): "does_not_contain" is UNCONFIRMED (assertion.comparison:does_not_contain); matched to notContains by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/assertions/12/comparison` (`assertions-and-extractions` step 0): "has_key" is UNCONFIRMED (assertion.comparison:has_key); matched to hasKey by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/assertions/14/comparison` (`assertions-and-extractions` step 0): "is_null" is UNCONFIRMED (assertion.comparison:is_null); matched to isNull by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/assertions/16/source` (`assertions-and-extractions` step 0): "response_headers" is UNCONFIRMED (assertion.source:response_headers); matched to header by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/assertions/17/source` (`assertions-and-extractions` step 0): "response_size" is UNCONFIRMED (assertion.source:response_size); matched to responseSize by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/assertions/4/comparison` (`assertions-and-extractions` step 0): "is_greater_than" is UNCONFIRMED (assertion.comparison:is_greater_than); matched to greaterThan by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/assertions/5/comparison` (`assertions-and-extractions` step 0): "is_greater_than_or_equal" is UNCONFIRMED (assertion.comparison:is_greater_than_or_equal); matched to greaterThanOrEqual by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/assertions/8/comparison` (`assertions-and-extractions` step 0): "is_empty" is UNCONFIRMED (assertion.comparison:is_empty); matched to empty by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/assertions/9/comparison` (`assertions-and-extractions` step 0): "is_not_empty" is UNCONFIRMED (assertion.comparison:is_not_empty); matched to notEmpty by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/auth` (`auth-body-flags` step 0): Basic auth becomes an Authorization header reading {{env.RUNSCOPE_AUTH_BODY_FLAGS_STEP_0_BASIC_AUTH}}; the username and password are never copied. Set RUNSCOPE_AUTH_BODY_FLAGS_STEP_0_BASIC_AUTH to the base64 of the Runscope username and password joined by a colon.
- `/steps/0/variables/1/source` (`assertions-and-extractions` step 0): The source "response_headers" is UNCONFIRMED (extraction.source:response_headers); matched to from: header by the documented name. Confirm the name against a real Runscope export.
- `/steps/0/variables/2/source` (`assertions-and-extractions` step 0): The source "response_status" is UNCONFIRMED (extraction.source:response_status); matched to from: status by the documented name. Confirm the name against a real Runscope export.
- `/steps/1/auth` (`auth-body-flags` step 1): OAuth 1.0 is not supported. The auth type "oauth1" is UNCONFIRMED (auth.type:oauth1). Credentials are never copied. Sign the requests another way, or keep the test in Runscope.
- `/steps/2/assertions/0/source` (`assertions-and-extractions` step 2): An XML body source has no stainlex equivalent. Assert on the body by hand, for example in a script.
- `/steps/2/auth` (`auth-body-flags` step 2): OAuth 2.0 is reported in phase 1. The auth type "oauth2" is UNCONFIRMED (auth.type:oauth2). Credentials are never copied. Fetch the token in an earlier request step, extract it, and send it as an Authorization header.
- `/steps/3/auth` (`auth-body-flags` step 3): Client certificates are not supported in phase 1. The auth type "client_certificate" is UNCONFIRMED (auth.type:client_certificate). Credentials are never copied. Keep the test in Runscope until stainlex supports client certificates.
- `/steps/3/test_uuid` (`every-step-type` step 3): The subtest names no test (no test_uuid). Add a use step naming the check it should run, by hand.
- `/steps/4/request/headers/Authorization` (`auth-body-flags` step 4): A secret-shaped value moved to {{env.RUNSCOPE_AUTHORIZATION}}. Set the environment variable RUNSCOPE_AUTHORIZATION where the check runs.
- `/steps/4/request/json/secret` (`auth-body-flags` step 4): A secret-shaped value moved to {{env.RUNSCOPE_SECRET}}. Set the environment variable RUNSCOPE_SECRET where the check runs.
- `/steps/4/step_type` (`every-step-type` step 4): A ghost step has no equivalent in phase 1. Rebuild the step by hand, or run it in Runscope until it has an equivalent.
- `/steps/5/form/name` (`auth-body-flags` step 5): The form entry "name" is kept; its shape is UNCONFIRMED (shape:step.form). Confirm the name against a real Runscope export.
- `/steps/5/step_type` (`every-step-type` step 5): The step type "mcp" is a newer type, UNCONFIRMED (step_type:mcp), and not supported in phase 1. Rebuild the step by hand, or run it in Runscope until it has an equivalent.
- `/steps/6/step_type` (`every-step-type` step 6): The step type "websocket" is a newer type, UNCONFIRMED (step_type:websocket), and not supported in phase 1. Rebuild the step by hand, or run it in Runscope until it has an equivalent.
- `/steps/7/args/limit` (`auth-body-flags` step 7): The args entry "limit" is kept; its shape is UNCONFIRMED (shape:step.args). Confirm the name against a real Runscope export.
- `/steps/7/step_type` (`every-step-type` step 7): The step type "curl" is a newer type, UNCONFIRMED (step_type:curl), and not supported in phase 1. Rebuild the step by hand, or run it in Runscope until it has an equivalent.
- `/steps/8/fragment` (`auth-body-flags` step 8): The meaning of fragment is UNCONFIRMED (shape:step.fragment). Check what the fragment does in Runscope and recreate it by hand.
- `/steps/8/skipped` (`auth-body-flags` step 8): The meaning of skipped is UNCONFIRMED (shape:step.skipped); the step is converted and will run. Delete the step if Runscope did not run it.
- `/steps/8/step_type` (`every-step-type` step 8): The step type "incoming" is a newer type, UNCONFIRMED (step_type:incoming), and not supported in phase 1. Rebuild the step by hand, or run it in Runscope until it has an equivalent.

## Markers written

- `every-step-type.monitor.yml` line 46: `/steps/3/test_uuid`
- `every-step-type.monitor.yml` line 53: `/steps/4/step_type`
- `every-step-type.monitor.yml` line 60: `/steps/5/step_type`
- `every-step-type.monitor.yml` line 67: `/steps/6/step_type`
- `every-step-type.monitor.yml` line 74: `/steps/7/step_type`
- `every-step-type.monitor.yml` line 81: `/steps/8/step_type`
- `every-step-type.monitor.yml` line 88: `/environments/0/integrations/0`
- `every-step-type.monitor.yml` line 93: `/environments/0/integrations/1`
- `every-step-type.monitor.yml` line 98: `/environments/0/integrations/2`
- `every-step-type.monitor.yml` line 103: `/environments/0/integrations/3`
- `every-step-type.monitor.yml` line 108: `/environments/0/integrations/4`
- `every-step-type.monitor.yml` line 113: `/environments/0/stop_on_failure`
- `every-step-type.monitor.yml` line 118: `/environments/1/integrations/1`
- `every-step-type.monitor.yml` line 123: `/environments/1/integrations/2`
- `every-step-type.monitor.yml` line 128: `/environments/1/integrations/3`
- `every-step-type.monitor.yml` line 133: `/environments/1/integrations/4`
- `every-step-type.monitor.yml` line 138: `/environments/1/integrations/5`
- `every-step-type.monitor.yml` line 143: `/environments/1/integrations/6`
- `every-step-type.monitor.yml` line 148: `/environments/1/stop_on_failure`
- `every-step-type.monitor.yml` line 153: `/environments/2/stop_on_failure`
- `every-step-type.monitor.yml` line 158: `/environments/3/emails`
- `every-step-type.monitor.yml` line 163: `/environments/3/stop_on_failure`
- `every-step-type.monitor.yml` line 168: `/environments/4/emails/notify_on`
- `every-step-type.monitor.yml` line 173: `/environments/4/emails`
- `every-step-type.monitor.yml` line 178: `/environments/4/stop_on_failure`
- `every-step-type.monitor.yml` line 183: `/environments/5/emails`
- `every-step-type.monitor.yml` line 188: `/environments/5/stop_on_failure`
- `every-step-type.monitor.yml` line 193: `/environments/6/emails`
- `every-step-type.monitor.yml` line 198: `/environments/6/stop_on_failure`
- `every-step-type.monitor.yml` line 203: `/environments/7/stop_on_failure`
- `every-step-type.monitor.yml` line 208: `/environments/7/verify_ssl`
- `every-step-type.monitor.yml` line 213: `/environments/7/preserve_cookies`
- `every-step-type.monitor.yml` line 218: `/environments/7/client_certificate`
- `every-step-type.monitor.yml` line 223: `/environments/7/regions`
- `every-step-type.monitor.yml` line 228: `/environments/7/remote_agents`
- `every-step-type.monitor.yml` line 233: `/environments/8/stop_on_failure`
- `every-step-type.monitor.yml` line 238: `/environments/8/script_library`
- `every-step-type.monitor.yml` line 243: `/schedules/1`
- `every-step-type.monitor.yml` line 248: `/schedules/2`
- `every-step-type.monitor.yml` line 253: `/schedules/3`
- `every-step-type.monitor.yml` line 258: `/schedules/4`
- `assertions-and-extractions.monitor.yml` line 119: `/steps/2/assertions/0/source`
- `auth-body-flags.monitor.yml` line 132: `/steps/1/auth`
- `auth-body-flags.monitor.yml` line 137: `/steps/2/auth`
- `auth-body-flags.monitor.yml` line 142: `/steps/3/auth`
- `auth-body-flags.monitor.yml` line 147: `/steps/8/fragment`
- `auth-body-flags.monitor.yml` line 152: `/steps/8/skipped`

## Subtest targets to import

None.

## Secrets moved to env

- `RUNSCOPE_API_KEY` at `/environments/Production/headers/X-Api-Key`
- `RUNSCOPE_API_KEY` at `/environments/Production/variables/apiKey`
- `RUNSCOPE_AUTHORIZATION` at `/steps/4/request/headers/Authorization`
- `RUNSCOPE_SECRET` at `/steps/4/request/json/secret`

## Values kept as plain text — review

- `baseUrl` at `/environments/Production/baseUrl`
- `baseUrl` at `/environments/Shared/baseUrl`
- `baseUrl` at `/environments/integrations-historical/baseUrl`
- `baseUrl` at `/environments/integrations-incident/baseUrl`
- `baseUrl` at `/environments/integrations-slack/baseUrl`
- `baseUrl` at `/environments/notify-all-runs/baseUrl`
- `baseUrl` at `/environments/notify-consecutive/baseUrl`
- `baseUrl` at `/environments/notify-failures/baseUrl`
- `baseUrl` at `/environments/notify-recovered/baseUrl`

## Engine note

Scripts run in Deno behind a Runscope-compatible shim, not on Runscope's V8 3.28 engine, so their behaviour can differ.
