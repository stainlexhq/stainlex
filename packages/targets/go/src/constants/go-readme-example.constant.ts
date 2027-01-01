import type { ISdkModel } from '@stainlex/sdk-model';
import {
  DiagnosticSeverity,
  type ITargetWarning,
  readmeBlockOmittedCode,
  ReadmeSectionKind,
} from '@stainlex/writer-kit';

import { GoReadmeBlock } from '../enums/go-readme-block.enum.js';
import type { IGoReadmeExampleSection } from '../interfaces/i-go-readme-example-section.js';

/** The context a README call is made with: `context.TODO()`, as every pinned README writes it. */
export const todoContext = 'context.TODO()';

/** The variable an example assigns its result to when the slot's `assign_to` names none (K, H). */
export const goExampleResultName = 'response';

/**
 * The slot name of the example a snippet's call is written as: no `readme.example_requests` slot,
 * only the carrier of the method's `docs.response_property` (F36).
 */
export const goSnippetExampleName = 'snippet';

/** The variable a streaming example assigns its stream to when `assign_to` names none, as TypeScript's README does. */
export const goExampleStreamName = 'stream';

/** The variable the pagination example calls each item when the slot's `assign_to` names none (UNCONFIRMED). */
export const goExampleItemName = 'item';

/** The sentence under Usage that every block follows (L README.md:45@0.116.0). */
export const goUsageSentence = 'The full API of this library can be found in [api.md](api.md).';

/**
 * The `readme.example_requests` slots each block reads, the first that the config sets being the one
 * used, as TypeScript's sections read their own slot, else `default`'s (`ReadmeSectionService`). The
 * pagination blocks read their own slot only, because `default` is not necessarily a list call.
 * Which slot each Go section reads is UNCONFIRMED: the pinned READMEs state none.
 */
export const goReadmeBlockSlots: Readonly<Record<GoReadmeBlock, readonly string[]>> = {
  [GoReadmeBlock.usage]: ['headline', 'default'],
  [GoReadmeBlock.requestOptions]: ['default'],
  [GoReadmeBlock.autoPaging]: ['pagination'],
  [GoReadmeBlock.pageByPage]: ['pagination'],
  [GoReadmeBlock.errors]: ['errors', 'default'],
  [GoReadmeBlock.timeouts]: ['timeouts', 'default'],
  [GoReadmeBlock.retries]: ['retries', 'default'],
  [GoReadmeBlock.rawResponse]: ['raw_response', 'default'],
};

/**
 * The README sections that hold a code block calling an SDK method, in README order, and where each
 * block follows its text (K README.md:168-300@4b86a0d, H README.md:258-400@8dd4897, L README.md:47-310@0.116.0).
 * A sentence that introduces a block ends in a colon in the pins, even in H's and O's Pagination,
 * which show no block; the text without a block keeps its full stop, so no section ends on a dangling colon.
 */
export const goReadmeExampleSections: readonly IGoReadmeExampleSection[] = [
  {
    kind: ReadmeSectionKind.usage,
    heading: 'Usage',
    anchors: [
      { line: goUsageSentence, lineBeforeBlock: goUsageSentence, block: GoReadmeBlock.usage },
    ],
  },
  {
    kind: ReadmeSectionKind.requestOptions,
    heading: 'RequestOptions',
    anchors: [
      {
        line: 'requests.',
        lineBeforeBlock: 'requests. For example:',
        block: GoReadmeBlock.requestOptions,
      },
    ],
  },
  {
    kind: ReadmeSectionKind.pagination,
    heading: 'Pagination',
    anchors: [
      {
        line: 'You can use `.ListAutoPaging()` methods to iterate through items across all pages.',
        lineBeforeBlock:
          'You can use `.ListAutoPaging()` methods to iterate through items across all pages:',
        block: GoReadmeBlock.autoPaging,
      },
      {
        line: 'with additional helper methods like `.GetNextPage()`.',
        lineBeforeBlock: 'with additional helper methods like `.GetNextPage()`, e.g.:',
        block: GoReadmeBlock.pageByPage,
      },
    ],
  },
  {
    kind: ReadmeSectionKind.errors,
    heading: 'Errors',
    anchors: [
      {
        line: 'To handle errors, we recommend that you use the `errors.As` pattern.',
        lineBeforeBlock: 'To handle errors, we recommend that you use the `errors.As` pattern:',
        block: GoReadmeBlock.errors,
      },
    ],
  },
  {
    kind: ReadmeSectionKind.timeouts,
    heading: 'Timeouts',
    anchors: [
      {
        line: 'To set a per-retry timeout, use `option.WithRequestTimeout()`.',
        lineBeforeBlock: 'To set a per-retry timeout, use `option.WithRequestTimeout()`.',
        block: GoReadmeBlock.timeouts,
      },
    ],
  },
  {
    kind: ReadmeSectionKind.retries,
    heading: 'Retries',
    anchors: [
      {
        line: 'You can use the `WithMaxRetries` option to configure or disable this.',
        lineBeforeBlock: 'You can use the `WithMaxRetries` option to configure or disable this:',
        block: GoReadmeBlock.retries,
      },
    ],
  },
  {
    kind: ReadmeSectionKind.rawResponses,
    heading: 'Accessing raw response data',
    anchors: [
      {
        line: 'you need to examine response headers, status codes, or other details.',
        lineBeforeBlock: 'you need to examine response headers, status codes, or other details.',
        block: GoReadmeBlock.rawResponse,
      },
    ],
  },
];

/**
 * Reports a `nested_params` example, which the Go README leaves out: no pinned Go README has the
 * nested-params section that TypeScript and Python write.
 *
 * @param model - the SDK model.
 * @returns one `Unsupported/ReadmeBlockOmitted` Note when the config sets the slot, else none.
 */
export const listNestedParamsNotes = ({ readmeExamples }: ISdkModel): ITargetWarning[] =>
  readmeExamples
    .filter(({ name }) => name === 'nested_params')
    .map(({ name }) => ({
      code: readmeBlockOmittedCode,
      severity: DiagnosticSeverity.note,
      specPointer: null,
      configKeyPath: `readme.example_requests.${name}`,
      description: `The ${name} example, its response_property included, is left out, because the Go README has no section for nested params`,
    }));
