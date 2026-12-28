import type { IDeprecationModel } from '@stainlex/sdk-model';

import { cliTarget } from './cli-target.constant.js';

/**
 * Says in a help text that what it is about is deprecated (P1). The mark comes first, so it is also seen
 * where a long text is cut short, as in completion.
 *
 * @param usage - the help text; may be empty.
 * @param deprecation - the deprecation of the flag, field, command or resource, or `null`.
 * @returns the text after `(deprecated)`, or `(deprecated: <message>)` when the spec or the config gives a
 *   message, on one line; the text alone when it is not deprecated for the CLI.
 */
export const toMarkedUsage = (usage: string, deprecation: IDeprecationModel | null): string => {
  const message =
    deprecation?.byTarget.find(({ target }) => target === cliTarget)?.message ??
    deprecation?.defaultMessage ??
    null;
  if (message === null) {
    return usage;
  }
  const reason = message.trim().replace(/\s+/gu, ' ');
  return `${reason === '' ? '(deprecated)' : `(deprecated: ${reason})`} ${usage}`.trim();
};
