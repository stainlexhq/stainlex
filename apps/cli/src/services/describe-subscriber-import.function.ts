import type { ISubscriberListImport } from '@stainlex/core';

/** What is said of how many people. */
interface ICountedLine {
  count: number;
  /** The sentence for one, and for several, each after the number. */
  words: readonly [string, string];
}

/** @returns the lines of which there is somebody. */
function toLines(lines: readonly ICountedLine[]): string[] {
  return lines
    .filter(({ count }) => count > 0)
    .map(({ count, words: [one, many] }) => `  ${String(count)} ${count === 1 ? one : many}`);
}

/** @returns some lines under a heading; none without any. */
function withHeading(heading: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : [heading, ...lines];
}

/** @returns who comes over. */
function describeArriving({ choiceGoneCount, counts }: ISubscriberListImport): string[] {
  return toLines([
    {
      count: counts.added,
      words: ['gets status updates from now on.', 'get status updates from now on.'],
    },
    {
      count: counts.asked,
      words: [
        'is asked once by email, since nothing shows that they agreed. They get nothing else before they say yes.',
        'are asked once by email, since nothing shows that they agreed. They get nothing else before they say yes.',
      ],
    },
    {
      count: counts.setAside,
      words: [
        'has an address that refuses email. Nothing is sent there.',
        'have an address that refuses email. Nothing is sent there.',
      ],
    },
    {
      count: counts.held,
      words: [
        'waits for a later version: this one sends email only.',
        'wait for a later version: this one sends email only.',
      ],
    },
    {
      count: choiceGoneCount - counts.nothingToAsk,
      words: [
        'of these hears of nothing until they choose anew: what they chose is gone.',
        'of these hear of nothing until they choose anew: what they chose is gone.',
      ],
    },
  ]);
}

/** @returns who stays behind, and why. */
function describeStaying({ counts, problemCount }: ISubscriberListImport): string[] {
  return toLines([
    {
      count: counts.known,
      words: ['is here already, and stays as they are.', 'are here already, and stay as they are.'],
    },
    {
      count: counts.left,
      words: [
        'left here, or was deleted. No list brings them back.',
        'left here, or were deleted. No list brings them back.',
      ],
    },
    {
      count: counts.askedBefore,
      words: [
        'was asked before and has not said yes. Nobody is asked twice.',
        'were asked before and have not said yes. Nobody is asked twice.',
      ],
    },
    {
      count: counts.nothingToAsk,
      words: [
        'has nothing left of what they chose, so there is nothing to ask. They can sign up on your page.',
        'have nothing left of what they chose, so there is nothing to ask. They can sign up on your page.',
      ],
    },
    {
      count: counts.repeated,
      words: [
        'stands in the list twice. Once is enough.',
        'stand in the list more than once. Once is enough.',
      ],
    },
    {
      count: problemCount,
      words: ['row cannot be taken as it is:', 'rows cannot be taken as they are:'],
    },
  ]);
}

/** @returns the rows that stay behind, by their lines. */
function describeProblems({ problemCount, problems }: ISubscriberListImport): string[] {
  const more = problemCount - problems.length;
  return [
    ...problems.map(({ line, text }) => `    line ${String(line)}: ${text}`),
    ...(more > 0 ? [`    and ${String(more)} more`] : []),
  ];
}

/** @returns the last sentence. */
function describeEnd({ counts }: ISubscriberListImport, isDryRun: boolean): string {
  if (isDryRun) return 'Nothing was changed. Run it again without --dry-run to import them.';
  return counts.asked > 0
    ? 'The import has sent nothing. The server asks people by itself, some each minute, once your test email has passed.'
    : 'The import has sent nothing.';
}

/**
 * Says what became of a list of subscribers, or would. No address is in it, because the output of a command is often kept in a log.
 *
 * @param imported - what became of whom.
 * @param isDryRun - whether nobody was imported.
 * @returns the text.
 */
export function describeSubscriberImport(
  imported: ISubscriberListImport,
  isDryRun: boolean,
): string {
  const { ignoredColumns } = imported;
  const arriving = describeArriving(imported);
  const lines = [
    ...(arriving.length === 0
      ? ['Nobody new comes over.']
      : withHeading(isDryRun ? 'Would come over:' : 'Came over:', arriving)),
    ...withHeading(isDryRun ? 'Would stay behind:' : 'Stayed behind:', [
      ...describeStaying(imported),
      ...describeProblems(imported),
    ]),
    ...(ignoredColumns.length === 0
      ? []
      : [`These columns are not read: ${ignoredColumns.join(', ')}.`]),
    describeEnd(imported, isDryRun),
  ];
  return `${lines.join('\n')}\n`;
}
