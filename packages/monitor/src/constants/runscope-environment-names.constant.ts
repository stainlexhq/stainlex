import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IManualConversion } from '../interfaces/i-manual-conversion.js';

/** The action of an item converted on an UNCONFIRMED Runscope name, as the step mappers word it. */
export const runscopeConfirmNameAction = 'Confirm the name against a real Runscope export.';

/**
 * The Basic auth `auth_type` value, with `username` and `password` beside it; confirmed by a real 2019 bucket export
 * (mapping page, dated 2026-12-12).
 */
export const runscopeBasicAuthType = 'basic';

/**
 * The auth kinds mapping page section 7 does not convert, by their UNCONFIRMED `auth_type` values
 * (`auth.type:*`).
 */
export const runscopeManualAuthTypes: ReadonlyMap<string, IManualConversion> = new Map([
  [
    'oauth2',
    {
      reason: 'OAuth 2.0 is reported in phase 1.',
      action:
        'Fetch the token in an earlier request step, extract it, and send it as an Authorization header.',
    },
  ],
  [
    'oauth1',
    {
      reason: 'OAuth 1.0 is not supported.',
      action: 'Sign the requests another way, or keep the test in Runscope.',
    },
  ],
  [
    'client_certificate',
    {
      reason: 'Client certificates are not supported in phase 1.',
      action: 'Keep the test in Runscope until stainlex supports client certificates.',
    },
  ],
]);

/**
 * A Runscope built-in template function call, such as `{{random_int(1,20)}}` (seen in real exports, 2026-12-12). A
 * check file's templates read only `{{name}}` and `{{env.NAME}}`, so such a call is sent as written.
 */
export const runscopeTemplateFunctionPattern = /\{\{\s*[A-Za-z_]\w*\([^{}]*\)\s*\}\}/g;

/**
 * A test's `trigger_url`, `https://api.runscope.com/radar/<uuid>/trigger`; group 1 is the uuid a subtest's `test_uuid`
 * is matched against (F48, 2026-12-12).
 */
export const runscopeTriggerUrlPattern = /\/radar\/([^/]+)\/trigger/;

/** The name of the stub check written for a subtest whose test is not in the import: this, then the test's uuid. */
export const runscopeSubtestStubPrefix = 'runscope-test-';

/**
 * The variable a stub check's one step reads and nothing sets, so the stub, and every check that uses it, fails as
 * `unresolvedVariable` before anything is sent (fix round 3, review M4).
 */
export const runscopeStubPlaceholderVariable = 'placeholderImportTheRunscopeTest';

/** The Slack `integration_type` value; UNCONFIRMED (`integration.type:slack`). */
export const runscopeSlackIntegrationType = 'slack';

/** The variable an imported Slack route reads its webhook from, before `RUNSCOPE_` and upper snake case. */
export const runscopeSlackWebhookName = 'slack webhook';

/** The PagerDuty `integration_type` value; UNCONFIRMED (`integration.type:pagerduty`, G7). */
export const runscopePagerDutyIntegrationType = 'pagerduty';

/**
 * The sender an imported email channel is written with: Runscope holds no sender, and `.invalid` (RFC 2606) can never
 * deliver, so a channel left unedited fails at the SMTP server instead of mailing from an address nobody chose.
 */
export const runscopeEmailFromPlaceholder = 'set-sender@example.invalid';

/**
 * The integrations mapping page section 9 reports, by their UNCONFIRMED `integration_type` values
 * (`integration.type:*`), each with the row's wording.
 */
export const runscopeReportedIntegrations: ReadonlyMap<string, string> = new Map([
  ['victorops', 'VictorOps is a later phase.'],
  ['opsgenie', 'OpsGenie is a later phase.'],
  ['servicenow', 'ServiceNow is a later phase.'],
  ['msteams', 'Microsoft Teams (Preview) is a later phase.'],
  ['grove', 'Grove is not converted.'],
  ['zapier', 'Zapier is not converted.'],
  ['datadog', 'Datadog is a historical integration and is not converted.'],
  ['splunk-on-call', 'Splunk On-Call is a historical integration and is not converted.'],
  ['hipchat', 'Whether HipChat still exists is UNCONFIRMED; it is not converted.'],
  ['newrelic', 'Whether New Relic still exists is UNCONFIRMED; it is not converted.'],
  ['jira', 'Whether Jira still exists is UNCONFIRMED; it is not converted.'],
]);

/**
 * The email triggers mapping page section 9 turns into `notify`, by their UNCONFIRMED `emails.notify_on` values
 * (`emails.notify_on:*`).
 */
export const runscopeNotifyModes: ReadonlyMap<string, MonitorNotifyMode> = new Map([
  ['all', MonitorNotifyMode.everyRun],
  ['failures', MonitorNotifyMode.failures],
]);

/** The "back to passing" email trigger; UNCONFIRMED (`emails.notify_on:recovered`). */
export const runscopeRecoveredTrigger = 'recovered';

/** The consecutive-failures email trigger; UNCONFIRMED (`emails.notify_on:threshold`). */
export const runscopeThresholdTrigger = 'threshold';
