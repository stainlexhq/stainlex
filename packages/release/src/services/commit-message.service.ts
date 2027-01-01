import { compareOrdinal, describeDefaultChange, type ISdkModelDiff } from '@stainlex/sdk-model';

import {
  changedDefaultsHeading,
  fixCommitType,
  generatedCommitDescription,
  generatedCommitScope,
} from '../constants/commit-message.constant.js';
import { featureCommitType } from '../constants/release-commits.constant.js';
import type { ICommitMessageSection } from '../interfaces/i-commit-message-section.js';
import type { IBreakingChangeAcknowledgement } from '../interfaces/i-breaking-change-acknowledgement.js';

/**
 * Writes the commit message of a generated change from the SDK-model diff (F38), with no model, no
 * clock and no randomness: the same diff always gives the same message (P3).
 *
 * @remarks
 * The header is `feat(api): api update` when the head model adds a method or the diff is empty, else
 * `fix(api): api update`, and carries a `!` when a break is acknowledged. The body layout, the scope
 * `api` beyond Stainless's default message, the footer for an acknowledgement with no reason, and
 * typing a diff that only changes defaults `fix` (the changelog shows `fix`, so it releases a patch) are
 * UNCONFIRMED (no pinned source fixes them). Every message parses back through
 * `ConventionalCommitService.parseMessage` with the type and breaking flag written here.
 */
export class CommitMessageService {
  /**
   * Writes the message.
   *
   * @param diff - what changed between the base and head SDK models.
   * @param breaks - the acknowledged breaks, each from an F41 ignore entry; empty when there are none.
   * @returns the whole message: header, a body listing added, removed and changed methods and
   *   defaults in ordinal order, and one `BREAKING CHANGE: <symbol>: <reason>` footer per break,
   *   whatever the type. An empty diff with no break gives only the header.
   */
  writeMessage(diff: ISdkModelDiff, breaks: readonly IBreakingChangeAcknowledgement[]): string {
    const type = this.resolveType(diff);
    const bang = breaks.length > 0 ? '!' : '';
    const header = `${type}(${generatedCommitScope})${bang}: ${generatedCommitDescription}`;
    return [header, ...this.writeBody(diff), ...this.writeFooters(breaks)].join('\n\n');
  }

  /**
   * Picks the type: `feat` when a method is added or the diff is empty, else `fix`.
   *
   * @param diff - the model diff.
   * @returns the type.
   */
  private resolveType(diff: ISdkModelDiff): string {
    return diff.addedMethods.length > 0 || this.isEmpty(diff) ? featureCommitType : fixCommitType;
  }

  /**
   * Tells whether the two models are equal.
   *
   * @param diff - the model diff.
   * @returns `true` when all four lists are empty.
   */
  private isEmpty(diff: ISdkModelDiff): boolean {
    return (
      diff.addedMethods.length === 0 &&
      diff.removedMethods.length === 0 &&
      diff.changedMethods.length === 0 &&
      diff.changedDefaults.length === 0
    );
  }

  /**
   * Writes the body's sections, each a heading line and one `- ` line per entry.
   *
   * @param diff - the model diff.
   * @returns the non-empty sections, in the fixed order added, removed, changed, defaults.
   */
  private writeBody(diff: ISdkModelDiff): string[] {
    const sections: readonly ICommitMessageSection[] = [
      { heading: 'Added methods:', entries: diff.addedMethods.map((method) => method.methodKey) },
      {
        heading: 'Removed methods:',
        entries: diff.removedMethods.map((method) => method.methodKey),
      },
      {
        heading: 'Changed methods:',
        entries: diff.changedMethods.map(
          (method) =>
            `${method.methodKey} (${[...method.changedFields].sort(compareOrdinal).join(', ')})`,
        ),
      },
      {
        heading: changedDefaultsHeading,
        entries: diff.changedDefaults.map(describeDefaultChange),
      },
    ];
    return sections
      .filter(({ entries }) => entries.length > 0)
      .map(({ heading, entries }) =>
        [heading, ...[...entries].sort(compareOrdinal).map((entry) => `- ${entry}`)].join('\n'),
      );
  }

  /**
   * Writes one `BREAKING CHANGE` footer per break, as a single paragraph.
   *
   * @param breaks - the acknowledged breaks.
   * @returns the footer paragraph, or nothing when there are no breaks.
   * @remarks A reason's whitespace runs, line breaks included, collapse to one space so it stays on
   *   its footer line.
   */
  private writeFooters(breaks: readonly IBreakingChangeAcknowledgement[]): string[] {
    if (breaks.length === 0) {
      return [];
    }
    const lines = [...breaks]
      .sort((left, right) => compareOrdinal(left.symbol, right.symbol))
      .map((acknowledgement) => {
        const reason = acknowledgement.reason?.replace(/\s+/g, ' ').trim() ?? '';
        return reason === ''
          ? `BREAKING CHANGE: ${acknowledgement.symbol}`
          : `BREAKING CHANGE: ${acknowledgement.symbol}: ${reason}`;
      });
    return [lines.join('\n')];
  }
}
