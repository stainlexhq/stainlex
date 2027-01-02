import {
  acceptedDriftGuideUrl,
  acceptedDriftMeanings,
} from '../constants/accepted-drift.constant.js';
import { reviewRequestItemsMaxLength } from '../constants/adoption-push.constant.js';
import type { IAcceptedDriftGroup } from '../interfaces/i-accepted-drift-group.js';
import type { IAcceptedSurfaceChange } from '../interfaces/i-accepted-surface-change.js';

/**
 * Groups the accepted differences by kind, the kinds that can break code first (D279).
 *
 * @param changes - the accepted differences, in ordinal path order.
 * @returns one group per kind that has any.
 */
export function groupAcceptedChanges(
  changes: readonly IAcceptedSurfaceChange[],
): readonly IAcceptedDriftGroup[] {
  return acceptedDriftMeanings
    .map((meaning) => ({
      ...meaning,
      items: changes
        .filter(({ kind }) => kind === meaning.kind)
        .map(({ description }) => description),
    }))
    .filter(({ items }) => items.length > 0);
}

/**
 * Writes one difference as a list item in a code span, so a type's `<T>` is not read as HTML.
 *
 * @param item - what changed.
 * @returns the line.
 */
function renderItem(item: string): string {
  return item.includes('`') ? `- \`\` ${item} \`\`` : `- \`${item}\``;
}

/**
 * Writes the accepted differences as Markdown: the guide's link, then each kind with its count, its
 * meaning and its differences.
 *
 * @param groups - the accepted differences, by kind.
 * @param maxItemsLength - how many characters the listed differences may take in all, for a forge that
 *   limits a pull request's body; `null` for no limit.
 * @returns the paragraphs and lists, with no heading. Every kind is always named with its count; the
 *   differences that do not fit are counted under it.
 */
export function renderAcceptedGroups(
  groups: readonly IAcceptedDriftGroup[],
  maxItemsLength: number | null,
): string {
  let lengthLeft = maxItemsLength ?? Number.POSITIVE_INFINITY;
  const sections = groups.map(({ meaning, items }) => {
    const lines: string[] = [];
    for (const line of items.map(renderItem)) {
      if (line.length > lengthLeft) {
        break;
      }
      lengthLeft -= line.length + 1;
      lines.push(line);
    }
    const unlisted = items.length - lines.length;
    if (unlisted > 0) {
      lengthLeft = 0;
      lines.push(`- and ${String(unlisted)} more, which the report of \`stainlex adopt\` lists`);
    }
    return `**${meaning}** (${String(items.length)})\n\n${lines.join('\n')}`;
  });
  return [
    `The public surface of the SDK differs here from the last Stainless release. What to do about the kinds that can break code: [the migration guide](${acceptedDriftGuideUrl}).`,
    ...sections,
  ].join('\n\n');
}

/**
 * Lists the accepted differences of the public surface for the reader of a pull request, by kind, the
 * kinds that can break code first. The adoption PR and the adoption conflict PR both carry it.
 *
 * @param acceptedChanges - the differences.
 * @returns a heading and the list; nothing when there is none.
 */
export function describeAcceptedChanges(
  acceptedChanges: readonly IAcceptedSurfaceChange[],
): readonly string[] {
  return acceptedChanges.length === 0
    ? []
    : [
        '## Accepted differences',
        renderAcceptedGroups(groupAcceptedChanges(acceptedChanges), reviewRequestItemsMaxLength),
      ];
}
