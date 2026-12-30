import type { ILinkedPage } from '@stainlex/status';

import type { ILinkedPageGroup } from '../interfaces/i-linked-page-screen.js';

/**
 * Puts the lines of the list together as readers see them (F50, hub design H3.1).
 *
 * @param lines - the lines, in the page's order.
 * @returns the groups, each where its first line stands, and between them the lines without one.
 */
export function arrangeLinkedPages(lines: readonly ILinkedPage[]): readonly ILinkedPageGroup[] {
  const groups: ILinkedPageGroup[] = [];
  for (const line of lines) {
    const { groupName } = line;
    const last = groups.at(-1);
    const own =
      groupName === null
        ? [last].find((group) => group?.groupName === null)
        : groups.find((group) => group.groupName === groupName);
    if (own === undefined) {
      groups.push({ groupName, lines: [line] });
    } else {
      own.lines.push(line);
    }
  }
  return groups;
}

/**
 * Lists what can be moved on the page itself: each group as one, and the lines without a group.
 *
 * @param lines - the lines, in the page's order.
 * @returns the groups and the lines, in order. The id of a group's first line stands for the group, as it has none.
 */
export function listPageRows(lines: readonly ILinkedPage[]): readonly ILinkedPageGroup[] {
  return arrangeLinkedPages(lines).flatMap((group) =>
    group.groupName === null
      ? group.lines.map((line) => ({ groupName: null, lines: [line] }))
      : [group],
  );
}

/**
 * Makes the order of the whole list from the order of one of its parts.
 *
 * @param lines - the lines, in the page's order.
 * @param groupLine - a line of the group that was put in order; `null` when it was the page itself.
 * @param orderedIds - the ids of that part, in their new order.
 * @returns the ids of all lines. An id that is not there any more stays in it, so that the change is refused.
 */
export function toWholeOrder(
  lines: readonly ILinkedPage[],
  groupLine: ILinkedPage | null,
  orderedIds: readonly string[],
): readonly string[] {
  const rows = listPageRows(lines);
  if (groupLine === null) {
    return orderedIds.flatMap((id) => {
      const row = rows.find(({ lines: [first] }) => first?.id === id);
      return row === undefined ? [id] : row.lines.map((line) => line.id);
    });
  }
  return rows.flatMap((row) =>
    row.groupName === groupLine.groupName ? orderedIds : row.lines.map(({ id }) => id),
  );
}
