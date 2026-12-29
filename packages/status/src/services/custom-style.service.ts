import {
  type CSSToken,
  isTokenAtKeyword,
  isTokenCloseParen,
  isTokenDelim,
  isTokenFunction,
  isTokenIdent,
  isTokenOpenCurly,
  isTokenOpenParen,
  isTokenSemicolon,
  isTokenString,
  isTokenURL,
  tokenize,
} from '@csstools/css-tokenizer';

import { customTextLimits } from '../constants/custom-text-limits.constant.js';
import { CustomTextFault } from '../enums/custom-text-fault.enum.js';
import type { ICustomTextProblem, ITextPlace } from '../interfaces/i-custom-text-problem.js';
import { findLengthProblem } from './find-length-problem.function.js';
import { isOwnFileAddress } from './own-file-address.function.js';

/** The functions in which a text is the address of a file. */
const addressFunctions: ReadonlySet<string> = new Set([
  'url',
  'src',
  'image-set',
  '-webkit-image-set',
]);

/** Tags that come along when somebody copies a style from a page. `(400px <width)` is CSS. */
const pastedTags: ReadonlySet<string> = new Set(['style', 'link', 'script']);

/** What is known at one token of a stylesheet. */
interface ITokenContext {
  /** The functions and brackets that are open, the innermost last; a bracket has no name. */
  openFunctions: string[];
  /** Whether an `@import` has begun and has not named its file yet. */
  isImporting: boolean;
}

/**
 * Checks the stylesheet of a team's own (F50, D263).
 *
 * @remarks
 * The stylesheet is a file of its own, so nothing in it can end the page or run in it. The page's policy lets it load files of
 * the page's own host only. This says so before it is saved, instead of leaving a picture out in silence. It is no second
 * lock: an address put together from parts passes here and is stopped there.
 */
export class CustomStyleService {
  /**
   * Finds the first thing that cannot be in the stylesheet. A mistake that browsers skip over is none.
   *
   * @param css - the stylesheet.
   * @returns the problem and its place; `null` when there is none.
   */
  findProblem(css: string): ICustomTextProblem | null {
    const lengthProblem = findLengthProblem(css, customTextLimits.cssBytes);
    if (lengthProblem !== null) return lengthProblem;
    const context: ITokenContext = { openFunctions: [], isImporting: false };
    const tokens = tokenize({ css });
    for (const [index, token] of tokens.entries()) {
      const place = toPlace(css, token[2]);
      if (isTagStart(token, tokens[index + 1])) {
        return { fault: CustomTextFault.tagInCss, subject: '', ...place };
      }
      const address = readAddress(token, context);
      if (address !== null && !isOwnFileAddress(address)) {
        return { fault: CustomTextFault.otherHost, subject: address, ...place };
      }
      updateContext(token, context);
    }
    return null;
  }
}

/** @returns whether a tag of HTML begins here. */
function isTagStart(token: CSSToken, next: CSSToken | undefined): boolean {
  if (!isTokenDelim(token) || token[4].value !== '<') return false;
  return (
    (isTokenDelim(next) && next[4].value === '/') ||
    (isTokenIdent(next) && pastedTags.has(next[4].value.toLowerCase()))
  );
}

/** @returns the address of a file that a token holds, without its escapes; `null` when it holds none. */
function readAddress(
  token: CSSToken,
  { isImporting, openFunctions }: ITokenContext,
): string | null {
  if (isTokenURL(token)) return token[4].value;
  const isAddress = isImporting || addressFunctions.has(openFunctions.at(-1) ?? '');
  return isTokenString(token) && isAddress ? token[4].value : null;
}

/** Takes a token into account for those after it. */
function updateContext(token: CSSToken, context: ITokenContext): void {
  if (isTokenFunction(token)) {
    context.openFunctions.push(token[4].value.toLowerCase());
  } else if (isTokenOpenParen(token)) {
    context.openFunctions.push('');
  } else if (isTokenCloseParen(token)) {
    context.openFunctions.pop();
  }
  if (isTokenAtKeyword(token)) {
    context.isImporting = token[4].value.toLowerCase() === 'import';
  } else if (endsImport(token)) {
    context.isImporting = false;
  }
}

/** @returns whether an `@import` has named its file, or is over without one. */
function endsImport(token: CSSToken): boolean {
  return (
    isTokenString(token) || isTokenURL(token) || isTokenSemicolon(token) || isTokenOpenCurly(token)
  );
}

/** @returns the line and the character of a position in a text. */
function toPlace(text: string, position: number): ITextPlace {
  const before = text.slice(0, position);
  return { line: before.split('\n').length, column: position - before.lastIndexOf('\n') };
}
