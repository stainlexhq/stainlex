/** The runes `unicode.IsPrint` takes beyond ASCII: letters, marks, numbers, punctuation and symbols. */
const goPrintablePattern = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;

/** The one-letter escapes `strconv.Quote` writes for the control characters that have one. */
const goShortEscapes: ReadonlyMap<string, string> = new Map([
  ['\u0007', '\\a'],
  ['\b', '\\b'],
  ['\f', '\\f'],
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t'],
  ['\v', '\\v'],
]);

/**
 * Writes a rune Go does not print raw as `strconv.Quote` escapes it.
 *
 * @param character - one code point that `unicode.IsPrint` refuses.
 * @param codePoint - its code point.
 * @returns its escape.
 * @remarks
 * - A control character takes its one-letter escape where Go has one, else `\xNN`, as does DEL.
 * - Any other rune is written `\uNNNN` or `\UNNNNNNNN`, lowercase hex. A lone surrogate, which
 *   has no UTF-8 form and which Go refuses as an escape, is written `\ufffd`, the rune it encodes to.
 */
function toGoRuneEscape(character: string, codePoint: number): string {
  const shortEscape = goShortEscapes.get(character);
  if (shortEscape !== undefined) {
    return shortEscape;
  }
  if (codePoint < 0x80) {
    return `\\x${codePoint.toString(16).padStart(2, '0')}`;
  }
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
    return '\\ufffd';
  }
  return codePoint < 0x10000
    ? `\\u${codePoint.toString(16).padStart(4, '0')}`
    : `\\U${codePoint.toString(16).padStart(8, '0')}`;
}

/**
 * Writes one character as `strconv.Quote` writes it inside a double-quoted Go literal.
 *
 * @param character - one code point of the text (a lone surrogate counts as one).
 * @returns the character itself when Go prints it raw, else its Go escape.
 * @remarks
 * `"` and `\` take a backslash; a printable rune (`unicode.IsPrint`: ASCII space to `~`, or a
 * letter, mark, number, punctuation or symbol) is written raw; any other is escaped
 * (`toGoRuneEscape`).
 */
function toGoEscapedCharacter(character: string): string {
  if (character === '"' || character === '\\') {
    return `\\${character}`;
  }
  const codePoint = character.codePointAt(0) ?? 0;
  const isPrintable =
    codePoint < 0x80 ? codePoint >= 0x20 && codePoint < 0x7f : goPrintablePattern.test(character);
  return isPrintable ? character : toGoRuneEscape(character, codePoint);
}

/**
 * Writes text as a double-quoted Go string literal, by Go's `strconv.Quote` rules, so a spec's
 * text can never end the literal or write Go source into the SDK.
 *
 * @param text - the text, for example a wire name, an enum value or a header name.
 * @returns the literal, for example `"account_id"` or `"a\"b\\c\n"`.
 * @remarks
 * Every Go string literal and struct-tag value the target writes from a spec goes through here:
 * `strconv.Unquote`, which `reflect.StructTag.Get` uses for a tag's value, reads it back to the
 * text. For printable ASCII it agrees with `JSON.stringify`, so ordinary names are written as before.
 */
export function toGoStringLiteral(text: string): string {
  return `"${Array.from(text, toGoEscapedCharacter).join('')}"`;
}

/**
 * Writes a struct tag as a Go string literal: raw (backquoted) as Go code writes one, or
 * interpreted (double-quoted) when the tag holds a backquote, which a raw literal cannot hold.
 *
 * @param tag - the tag, its values already written by `toGoStringLiteral`, for example
 *   `json:"id,omitzero" api:"required"`.
 * @returns `` `json:"id,omitzero"` ``, or `"json:\"a`b\""` for a wire name holding a backquote.
 * @remarks
 * A tag value written by `toGoStringLiteral` holds no line break or other control character, so
 * the backquote is the one character that sends a tag to the interpreted form.
 */
export function toGoStructTag(tag: string): string {
  return tag.includes('`') ? toGoStringLiteral(tag) : `\`${tag}\``;
}

/**
 * Removes the double-quoted string literals of some Go code, whose text names no package.
 *
 * @param code - the code.
 * @returns the code without them; a literal that never ends stays.
 */
export function removeGoStringLiterals(code: string): string {
  const pieces: string[] = [];
  let start = 0;
  let opening = code.indexOf('"');
  while (opening !== -1) {
    const closing = findClosingQuote(code, opening);
    if (closing === -1) {
      break;
    }
    pieces.push(code.slice(start, opening));
    start = closing + 1;
    opening = code.indexOf('"', start);
  }
  return [...pieces, code.slice(start)].join('');
}

/** Finds the quote that ends the literal a quote opens, or `-1`; each character is read once. */
function findClosingQuote(code: string, opening: number): number {
  let index = opening + 1;
  while (index < code.length && code[index] !== '"') {
    index += code[index] === '\\' ? 2 : 1;
  }
  return index < code.length ? index : -1;
}
