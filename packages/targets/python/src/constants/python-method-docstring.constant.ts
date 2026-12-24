import { resolveRepositorySlug } from '@stainlex/config';

import { PythonDocstringBlockKind } from '../enums/python-docstring-block-kind.enum.js';
import type { IDocstringSentenceCut } from '../interfaces/i-docstring-sentence-cut.js';
import type { IPythonArgument } from '../interfaces/i-python-argument.js';
import type { IPythonDocstringBlock } from '../interfaces/i-python-docstring-block.js';
import type { IResourceMethodParts } from '../interfaces/i-resource-method-parts.js';
import type { IWrapperPropertyDocstring } from '../interfaces/i-wrapper-property-docstring.js';
import {
  escapeLine,
  escapeSingleLine,
  joinBlockLines,
  readFieldBlocks,
  singleLineLimit,
} from './python-docstring.constant.js';

/**
 * The method docstrings (task 432-M): the operation's text, then an `Args:` block, laid out as the
 * pinned SDKs lay them out (`wiki/02-spec/f22-python-m5a.md`, the method docstrings; A =
 * anthropic-sdk-python `@40155da`, I = isaacus-python `@12b6674`, O = OneBusAway python-sdk
 * `@b90fe1f`). The text and each argument's description are read into blocks as a field docstring
 * is (`readFieldBlocks`: wrapped at 80 columns, `- ` items, fences kept) and escaped by the same
 * one-pass `escapeLine`.
 */

/** A method docstring's indent, a class member's body (`I resources/embeddings.py:62-100@12b6674`). */
const docstringIndent = ' '.repeat(8);
/** A sentence end that more text follows on the same wrapped line (`P resources/files.py:73-75@5e36cd3`). */
const sentenceEndInLine = /\. (?=\S)/;
/** An `Args:` entry's indent below the docstring's (`I resources/embeddings.py:66@12b6674`). */
const argumentIndent = ' '.repeat(2);
/** An entry's later lines' indent below the docstring's (`I resources/embeddings.py:67,71@12b6674`). */
const argumentBodyIndent = ' '.repeat(6);

/**
 * The fixed entries of the request-option arguments that end every signature, in signature order
 * (`O resources/agency.py:58-64@b90fe1f`, `I resources/embeddings.py:93-99@12b6674`).
 */
const requestOptionEntries: readonly string[] = [
  'extra_headers: Send extra headers',
  'extra_query: Add additional query parameters to the request',
  'extra_body: Add additional JSON properties to the request',
  'timeout: Override the client-level default timeout for this request, in seconds',
];

/**
 * Lays out a method's docstring, indented as its body.
 *
 * @remarks
 * - **Text.** The operation's `description`, else its `summary` (`IResourceMethodParts.description`).
 *   A method with neither has no docstring: no pinned method lacks both (UNCONFIRMED).
 * - **One line.** A method with no argument besides the request options, whose text is one line
 *   within 79 characters, is `"""text"""` (`O resources/config.py:52@b90fe1f`); the 79 is the field
 *   docstring's, no pinned method being longer (UNCONFIRMED).
 * - **Opening.** The opening `"""` stands alone (`O resources/agencies_with_coverage.py:52-55`,
 *   `O resources/agency.py:54-55@b90fe1f`), unless a line of the first paragraph, wrapped at 80, holds
 *   a sentence end followed by more text on that line (`. ` then a character): the paragraph is cut
 *   there, the part before it going on the opening line and the rest keeping its wrapped lines after
 *   a blank one (`A resources/messages/batches.py:100-106,143-147@40155da`,
 *   `P resources/files.py:73-77`, `P resources/images.py:66-68@5e36cd3`). A sentence that ends at the
 *   end of a wrapped line is not cut (`P resources/images.py:619-621@5e36cd3`, the same at `:745`,
 *   `:871`, `:1624`, `:1750`, `:1876`). This one rule fits every pinned case, but A's spec is not tied
 *   to its SHA and P's is not pinned, so it is UNCONFIRMED.
 * - **`Args:`.** Written when the signature has any argument besides the request options, even when
 *   none is documented (`O resources/agency.py:57-64@b90fe1f`), and only then
 *   (`O resources/agencies_with_coverage.py:52-55@b90fe1f`): an entry per argument with a
 *   description, in signature order (`A resources/completions.py:111,209@40155da`), headers
 *   included (`A resources/models.py:65@40155da`), its description laid out with no summary split
 *   (`O resources/arrivals_and_departures_for_location.py`, `max_count`, against
 *   `O types/arrivals_and_departures_for_location_list_params.py:29-32@b90fe1f`), then the request
 *   options' fixed entries. A path argument has no entry: A writes one and O does not, from specs
 *   neither of which can be tied to its SHA (UNCONFIRMED). No pinned method takes an
 *   `idempotency_key`, so it has no entry (UNCONFIRMED).
 *
 * @param parts - the method's parts.
 * @param keywordArguments - the keyword arguments in the order this signature declares them.
 * @returns the docstring's lines, indented, an empty line for a blank one; none without text.
 */
export function renderMethodDocstring(
  parts: IResourceMethodParts,
  keywordArguments: readonly IPythonArgument[],
): readonly string[] {
  const { description } = parts;
  if (description === null || description.trim() === '') {
    return [];
  }
  const blocks = readFieldBlocks(description);
  const signatureArguments = listSignatureArguments(parts, keywordArguments);
  const hasArguments = parts.pathArgumentNames.length > 0 || signatureArguments.length > 0;
  const singleLine = hasArguments ? null : toSingleLine(blocks);
  if (singleLine !== null) {
    return [`${docstringIndent}${singleLine}`];
  }
  const lines = [
    ...layOutText(blocks),
    ...(hasArguments ? ['', 'Args:', ...renderArgumentEntries(signatureArguments)] : []),
    '"""',
  ];
  return lines.map((line) => (line === '' ? '' : `${docstringIndent}${line}`));
}

/** The arguments after the path arguments, in signature order: a raw body's, the keyword ones, the headers. */
function listSignatureArguments(
  parts: IResourceMethodParts,
  keywordArguments: readonly IPythonArgument[],
): IPythonArgument[] {
  const positionalArgument = parts.upload?.positionalArgument ?? null;
  return [
    ...(positionalArgument === null ? [] : [positionalArgument]),
    ...keywordArguments,
    ...parts.headerArguments,
  ];
}

/** The one-line `"""…"""` of a text that is one line within 79 characters, else `null`. */
function toSingleLine(blocks: readonly IPythonDocstringBlock[]): string | null {
  const [first, ...rest] = blocks;
  const isOneLine =
    rest.length === 0 &&
    first?.kind === PythonDocstringBlockKind.paragraph &&
    first.lines.length === 1;
  return isOneLine && first.text.length <= singleLineLimit
    ? `"""${escapeSingleLine(first.lines[0] ?? '')}"""`
    : null;
}

/**
 * The text's lines after the opening quotes, escaped: the opening `"""` alone, or carrying the first
 * paragraph's first sentence as wrapped, cut from the rest by a blank line.
 */
function layOutText(blocks: readonly IPythonDocstringBlock[]): string[] {
  const [first, ...rest] = blocks;
  const cut = first === undefined ? null : cutFirstSentence(first);
  if (cut === null) {
    return ['"""', ...joinBlockLines(blocks).map((line) => escapeLine(line))];
  }
  const [opening = '', ...afterOpening] = cut.sentence.map((line) => escapeLine(line));
  return [
    `"""${opening}`,
    ...afterOpening,
    '',
    ...joinBlockLines([cut.remainder, ...rest]).map((line) => escapeLine(line)),
  ];
}

/**
 * Cuts a paragraph's wrapped lines at the first sentence end that more text follows on the same
 * line (see `renderMethodDocstring`, Opening), keeping both halves' lines as wrapped
 * (`A resources/messages/batches.py:100-106@40155da`).
 *
 * @returns the sentence's lines and the rest as a paragraph, or `null` for a block that is no
 *   paragraph, or a paragraph with no such sentence end.
 */
function cutFirstSentence(block: IPythonDocstringBlock): IDocstringSentenceCut | null {
  const index = block.lines.findIndex((line) => sentenceEndInLine.test(line));
  const line = block.lines[index];
  if (block.kind !== PythonDocstringBlockKind.paragraph || line === undefined) {
    return null;
  }
  const cutAt = line.search(sentenceEndInLine) + 1;
  const remainder = [line.slice(cutAt).trim(), ...block.lines.slice(index + 1)];
  return {
    sentence: [...block.lines.slice(0, index), line.slice(0, cutAt)],
    remainder: {
      kind: PythonDocstringBlockKind.paragraph,
      text: remainder.join(' '),
      lines: remainder,
    },
  };
}

/** The `Args:` entries: each documented argument's, then the request options', a blank line apart. */
function renderArgumentEntries(signatureArguments: readonly IPythonArgument[]): string[] {
  const entries = signatureArguments.flatMap(({ name, description }) => {
    if (description === null || description.trim() === '') {
      return [];
    }
    const [first = '', ...after] = joinBlockLines(readFieldBlocks(description));
    return [
      [
        `${argumentIndent}${name}: ${escapeLine(first)}`,
        ...after.map((line) => (line === '' ? '' : `${argumentBodyIndent}${escapeLine(line)}`)),
      ],
    ];
  });
  return [
    ...entries,
    ...requestOptionEntries.map((entry) => [`${argumentIndent}${entry}`]),
  ].flatMap((entry, index) => [...(index === 0 ? [] : ['']), ...entry]);
}

/**
 * The `with_raw_response` property's docstring text, the same in A, I and O
 * (`I resources/embeddings.py:30-35@12b6674`, `O resources/agency.py:26-31@b90fe1f`,
 * `A resources/models.py:27-32@40155da`).
 */
export const rawResponsePropertyDocstring: IWrapperPropertyDocstring = {
  summaryLines: [
    'This property can be used as a prefix for any HTTP method call to return',
    'the raw response object instead of the parsed content.',
  ],
  readmeAnchor: 'accessing-raw-response-data-eg-headers',
};

/**
 * The `with_streaming_response` property's docstring text, the same in A, I and O
 * (`I resources/embeddings.py:40-44@12b6674`, `O resources/agency.py:36-40@b90fe1f`,
 * `A resources/models.py:37-41@40155da`).
 */
export const streamingResponsePropertyDocstring: IWrapperPropertyDocstring = {
  summaryLines: [
    "An alternative to `.with_raw_response` that doesn't eagerly read the response body.",
  ],
  readmeAnchor: 'with_streaming_response',
};

/**
 * Lays out a resource wrapper property's docstring, indented as its body: the fixed text, then
 * `For more information, see https://www.github.com/<org>/<repo>#<anchor>`, the repository being
 * `targets.python.production_repo` without its `#branch`. Each pinned SDK links its own
 * `production_repo` (`I resources/embeddings.py:34@12b6674` and I's `isaacus-dev/isaacus-python`;
 * `O resources/agency.py:30@b90fe1f` and O's `OneBusAway/python-sdk`). With no `production_repo`
 * the property has no docstring: what Stainless links to then is UNCONFIRMED.
 *
 * @param docstring - the property's fixed text.
 * @param productionRepo - `targets.python.production_repo`, if set.
 * @returns the docstring's lines, or none without a repository.
 */
export function renderWrapperPropertyDocstring(
  docstring: IWrapperPropertyDocstring,
  productionRepo: string | null | undefined,
): readonly string[] {
  const repository = resolveRepositorySlug(productionRepo);
  if (repository === null) {
    return [];
  }
  return [
    '"""',
    ...docstring.summaryLines,
    '',
    `For more information, see https://www.github.com/${repository}#${docstring.readmeAnchor}`,
    '"""',
  ].map((line) => (line === '' ? '' : `${docstringIndent}${line}`));
}
