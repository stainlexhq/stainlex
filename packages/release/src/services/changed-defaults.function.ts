import { changedDefaultsHeading } from '../constants/commit-message.constant.js';
import type { IChangedDefault } from '../interfaces/i-changed-default.js';
import type { IConventionalCommit } from '../interfaces/i-conventional-commit.js';

/** One entry of the list, as `describeDefaultChange` writes it: `- client.timeoutMs: 60000 to 30000`. */
const changedDefaultPattern = /^- ([\w$.-]+): ([\d.]+|none) to ([\d.]+|none)$/u;

/**
 * Reads the defaults a generated commit's message lists (D273). A person may have edited the message: what no longer has
 * the form is left out.
 *
 * \param lines - the message's lines.
 * \returns the changes, in the order listed; none without the list.
 */
export function readChangedDefaults(lines: readonly string[]): IChangedDefault[] {
  const start = lines.indexOf(changedDefaultsHeading);
  if (start === -1) {
    return [];
  }
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => !line.startsWith('- '));
  return after.slice(0, end === -1 ? undefined : end).flatMap((line) => {
    const [, name, from, to] = changedDefaultPattern.exec(line) ?? [];
    return name === undefined || from === undefined || to === undefined ? [] : [{ name, from, to }];
  });
}

/**
 * Sums up what a release changes, as its users see it: from the value of the last release to the one of this release. A
 * default that was changed and put back is no change.
 *
 * \param commits - the release's commits, oldest first.
 * \returns one change for each default, in the order first changed.
 */
export function sumChangedDefaults(commits: readonly IConventionalCommit[]): IChangedDefault[] {
  const byName = new Map<string, IChangedDefault>();
  for (const change of commits.flatMap(({ changedDefaults = [] }) => changedDefaults)) {
    byName.set(change.name, { ...change, from: byName.get(change.name)?.from ?? change.from });
  }
  return [...byName.values()].filter(({ from, to }) => from !== to);
}
