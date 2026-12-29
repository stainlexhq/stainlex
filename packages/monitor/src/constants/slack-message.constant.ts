/** The bar colour of a failed or skipped check's card. */
export const slackFailedColor = '#D93F0B';

/** The bar colour of a passed or recovered check's card. */
export const slackPassedColor = '#2EB67D';

/** The bar colour of the card of a check the run did not reach: neither good nor bad. */
export const slackNotRunColor = '#8D8D8D';

/** The most cards one message carries; the rest become `…and <n> more` (design §6). */
export const maxSlackCards = 5;

/** The most failed assertions a failed card lists (appendix B.2). */
export const maxSlackFailedAssertions = 5;

/** The most invalid check files a message lists (appendix B.5). */
export const maxSlackInvalidFiles = 5;

/** What stands where a value is unknown (appendix B.1, B.4). */
export const slackNotAvailable = 'n/a';

/** The diagnostic code of an invalid check file (appendix E). */
export const checkFileInvalidCode = 'Monitor/CheckFileInvalid';

/** The `Status` field's values; a recovered check names the failed runs before it (the 2026-12-11 card layout). */
export const slackStatusLabels = {
  passed: 'Passed',
  failed: 'Failed',
  skipped: 'Skipped',
  notRun: 'Not run',
} as const;

/** The field headings of a card, in column order: two per row. */
export const slackFieldTitles = {
  status: 'Status',
  requests: 'Requests executed',
  environment: 'Environment',
  assertions: 'Assertions passed',
  runner: 'Runner',
  scripts: 'Scripts passed',
  responseTime: 'Total response time (ms)',
  schemaChecks: 'Schema checks',
} as const;

/** The top line of a run that reached every check, before its links. */
export const slackTopLine = 'Monitor run completed.';

/** The link texts of the top line. */
export const slackLinkTexts = { viewRun: 'View full run', editCheck: 'Edit check' } as const;

/** The separator between the top line's links. */
export const slackLinkSeparator = ' · ';
