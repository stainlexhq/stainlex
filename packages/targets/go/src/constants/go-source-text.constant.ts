/** A string or raw string literal, a bracket, or a comma, in one line of Go. */
const tokenPattern = /"(?:\\.|[^"\\])*"|`[^`]*`|[[({]|[\])}]|,/g;

/**
 * Splits a Go list, such as a method's arguments, at its commas.
 *
 * @param text - the list, on one line, without its own brackets.
 * @returns the entries, trimmed; a comma in brackets or a string separates nothing.
 */
export function splitGoList(text: string): string[] {
  const entries: string[] = [];
  let depth = 0;
  let start = 0;
  for (const match of text.matchAll(tokenPattern)) {
    const [token] = match;
    if (token === ',' && depth === 0) {
      entries.push(text.slice(start, match.index));
      start = match.index + 1;
    } else {
      depth += toDepthChange(token);
    }
  }
  return [...entries, text.slice(start)]
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/**
 * Finds the bracket that closes the one a text starts with.
 *
 * @param text - the text, whose first character opens a bracket.
 * @returns the closing bracket's index, or `-1` when none closes it.
 */
export function findClosingBracket(text: string): number {
  let depth = 0;
  for (const match of text.matchAll(tokenPattern)) {
    depth += toDepthChange(match[0]);
    if (depth === 0) {
      return match.index;
    }
  }
  return -1;
}

/** Says how a token changes the bracket depth. */
function toDepthChange(token: string): number {
  if (token === '[' || token === '(' || token === '{') {
    return 1;
  }
  return token === ']' || token === ')' || token === '}' ? -1 : 0;
}
