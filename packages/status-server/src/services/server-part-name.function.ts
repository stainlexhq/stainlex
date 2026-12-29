import { statusConfigPartRules } from '@stainlex/status';

import { serverJobLabels } from '../constants/team-alert-words.constant.js';

/** What stands between a part and one thing about it, in the name under which that is remembered. */
export const partSubjectSeparator = ': ';

/** What each part is called, by its name in the database. */
const labelsByPart = new Map<string, string>([
  ...statusConfigPartRules.map(({ part, label }): [string, string] => [part, label]),
  ...Object.entries(serverJobLabels),
]);

/**
 * Says in plain words what does not work (F50, design part 3 §16.1), for Home and for the messages to the team.
 *
 * @param name - a `ServerPart`, or one thing about it, as `stoppedPart` holds it: `monitorHistory: the feed in /monitor`.
 * @returns the words, such as `reading the monitor: the feed in /monitor`.
 */
export function describeServerPart(name: string): string {
  const [part = '', ...subject] = name.split(partSubjectSeparator);
  return [labelsByPart.get(part) ?? part, ...subject].join(partSubjectSeparator);
}
