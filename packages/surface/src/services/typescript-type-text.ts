import type { ITypeScriptTextScanState } from '../interfaces/i-typescript-text-scan-state.js';

const openers = '([{<';
const closers = ')]}>';
const quotes = `"'\``;
const unionSeparator = ' | ';

/**
 * Moves a scan past one character of TypeScript type text, keeping count of open brackets and
 * generics and of the string it is inside. The `>` of an arrow `=>` closes nothing.
 *
 * @param state - the scan's state, updated in place.
 * @param text - the type text.
 * @param index - the character just read.
 */
function advance(state: ITypeScriptTextScanState, text: string, index: number): void {
  const char = text.charAt(index);
  if (state.openQuote !== '') {
    state.openQuote = char === state.openQuote ? '' : state.openQuote;
    return;
  }
  const isArrow = char === '>' && text.charAt(index - 1) === '=';
  state.openQuote = quotes.includes(char) ? char : '';
  state.depth += openers.includes(char) ? 1 : 0;
  state.depth -= closers.includes(char) && !isArrow ? 1 : 0;
}

/**
 * Lists the members of a TypeScript type text's top-level union (a language fact the shared position
 * policy judges): the text split at each ` | ` outside every bracket, generic and string, so
 * `"a" | "b"` lists two members and `Array<A | B>` one.
 *
 * @param typeText - the type text.
 * @returns the members, each once; none for empty text.
 */
export function listUnionMembers(typeText: string): Set<string> {
  const members = new Set<string>();
  const state: ITypeScriptTextScanState = { depth: 0, openQuote: '' };
  let memberStart = 0;
  for (let index = 0; index < typeText.length; index += 1) {
    const isSeparator =
      state.depth === 0 && state.openQuote === '' && typeText.startsWith(unionSeparator, index);
    if (isSeparator) {
      members.add(typeText.slice(memberStart, index));
      memberStart = index + unionSeparator.length;
      index = memberStart - 1;
    } else {
      advance(state, typeText, index);
    }
  }
  return typeText === '' ? members : members.add(typeText.slice(memberStart));
}
