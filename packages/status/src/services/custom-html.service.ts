import {
  defaultTreeAdapter,
  html as htmlNames,
  parseFragment,
  serialize,
  type Token,
  Tokenizer,
  type TokenHandler,
} from 'parse5';

import { customHtmlRules as rules } from '../constants/custom-html-rules.constant.js';
import { customTextLimits } from '../constants/custom-text-limits.constant.js';
import { CustomTextFault } from '../enums/custom-text-fault.enum.js';
import type { ICustomTextProblem } from '../interfaces/i-custom-text-problem.js';
import type { IOpenTag } from '../interfaces/i-open-tag.js';
import { findTagProblem, toProblem, toTagPlace } from './custom-html-tag.function.js';
import { findLengthProblem } from './find-length-problem.function.js';
import { type SafeHtml, trustRenderedMarkup } from './safe-html.function.js';

/** What browsers read as it is meant, although the standard calls it a mistake: an `&` that is no character's name. */
const harmlessErrors: ReadonlySet<string> = new Set([
  'missing-semicolon-after-character-reference',
  'unknown-named-character-reference',
]);

/** What is known of a text while its tokens are read. */
interface IHtmlReading {
  /** The open tags, the innermost last. */
  openTags: IOpenTag[];
  /** The first tag or attribute that cannot be there. */
  problem: ICustomTextProblem | null;
  /** The first place where the text is no HTML. */
  readProblem: ICustomTextProblem | null;
}

/**
 * Checks and draws the header and the footer of a team's own (F50, D263).
 *
 * @remarks
 * What is not allowed is refused with its place, and never taken out in silence. The check is not what keeps a script from
 * running: the page's policy is, and it holds for a text that came into the database in another way, too.
 */
export class CustomHtmlService {
  /**
   * Finds the first thing that cannot be in a header or a footer.
   *
   * @param html - the text.
   * @returns the problem and its place; `null` when there is none. Then every tag is closed where it was opened, so nothing
   *   around the text can change.
   */
  findProblem(html: string): ICustomTextProblem | null {
    const lengthProblem = findLengthProblem(html, customTextLimits.htmlBytes);
    if (lengthProblem !== null) return lengthProblem;
    const reading: IHtmlReading = { openTags: [], problem: null, readProblem: null };
    new Tokenizer({ sourceCodeLocationInfo: true }, createHandler(reading)).write(html, true);
    const { openTags, problem, readProblem } = reading;
    const lastOpen = openTags.at(-1);
    return (
      problem ??
      readProblem ??
      (lastOpen === undefined ? null : toProblem(CustomTextFault.openTag, lastOpen.name, lastOpen))
    );
  }

  /**
   * Draws a header or a footer.
   *
   * @param html - the text as the database holds it.
   * @returns the text as it was written; one that should not be there with all of its tags closed, so that the page stays
   *   whole around it. It is drawn all the same: what a later version refuses may be a team's header since long ago.
   */
  renderHtml(html: string): SafeHtml {
    if (this.findProblem(html) === null) return trustRenderedMarkup(html);
    const context = defaultTreeAdapter.createElement('div', htmlNames.NS.HTML, []);
    return trustRenderedMarkup(serialize(parseFragment(context, html, {})));
  }
}

/** @returns what the tokenizer tells of each token. A text and a comment can hold nothing that matters. */
function createHandler(reading: IHtmlReading): TokenHandler {
  const ignore = (): void => undefined;
  return {
    onStartTag: (token): void => {
      reading.problem ??= findTagProblem(token, reading.openTags);
      if (!token.selfClosing && !rules.voidTags.has(token.tagName)) {
        reading.openTags.push({ name: token.tagName, ...toTagPlace(token.location) });
      }
    },
    onEndTag: (token): void => {
      reading.problem ??= findEndProblem(token, reading.openTags);
      reading.openTags.pop();
    },
    onDoctype: ({ location }): void => {
      reading.problem ??= toProblem(CustomTextFault.unknownTag, '!doctype', toTagPlace(location));
    },
    onParseError: ({ code, startCol, startLine }): void => {
      if (harmlessErrors.has(code)) return;
      const place = { line: startLine, column: startCol };
      reading.readProblem ??= toProblem(CustomTextFault.unreadable, '', place);
    },
    ...{ onComment: ignore, onEof: ignore, onCharacter: ignore },
    ...{ onNullCharacter: ignore, onWhitespaceCharacter: ignore },
  };
}

/** @returns what is wrong with the end of a tag: another one is still open, or none is. */
function findEndProblem(
  { location, tagName }: Token.TagToken,
  openTags: readonly IOpenTag[],
): ICustomTextProblem | null {
  const last = openTags.at(-1);
  if (last?.name === tagName) return null;
  return last !== undefined && openTags.some(({ name }) => name === tagName)
    ? toProblem(CustomTextFault.openTag, last.name, last)
    : toProblem(CustomTextFault.strayEnd, tagName, toTagPlace(location));
}
