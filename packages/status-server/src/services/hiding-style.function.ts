import { decodeCharacters } from './decode-characters.function.js';

/** One thing that a style says, in lower case. */
interface IDeclaration {
  property: string;
  /** Without `!important`. */
  value: string;
}

/** Says of a value whether nobody sees the element because of it. */
type ValueRule = (value: string) => boolean;

/** Nothing of something, in any unit. */
const zero = /^(?:0(?:\.0*)?|\.0+)[a-z%]*$/;

/** So far to a side that the element is out of sight: 999 pixels, or a whole width of what it is in. */
const farAway = /^-?(?:\d{4}|999|\d{3}(?:\.\d+)?(?![\d.]|px))/;

/** The values of `clip` and `clip-path` that cut nothing off. */
const clipsNothing: ReadonlySet<string> = new Set([
  ...['auto', 'inherit', 'initial', 'none', 'revert', 'unset'],
]);

const isNone: ValueRule = (value) => value === 'none';

const isHiddenWord: ValueRule = (value) => value === 'hidden' || value === 'collapse';

const isZero: ValueRule = (value) => zero.test(value);

const isFarBack: ValueRule = (value) =>
  splitWords(value).some((word) => word.startsWith('-') && farAway.test(word));

const isOutside: ValueRule = (value) => /^-\d{3}/.test(value);

const isCutOff: ValueRule = (value) => {
  const [name = 'none', ...sizes] = splitWords(value);
  return !clipsNothing.has(name) && !(name === 'inset' && sizes.every(isZero));
};

/** `rgba(1, 2, 3, 0)` is five words; without the last one a colour hides nothing. */
const isClear: ValueRule = (value) => {
  const words = splitWords(value);
  return value === 'transparent' || (words.length === 5 && isZero(words[4] ?? ''));
};

const isMovedAway: ValueRule = (value) => splitWords(value).some((word) => farAway.test(word));

const isShrunk: ValueRule = (value) => splitWords(value).some(isZero);

const isTransformedAway: ValueRule = (value) =>
  value.split(')').some((call) => {
    const [name = '', sizes = ''] = call.trim().split('(');
    return (
      (name.startsWith('translate') && isMovedAway(sizes)) ||
      (name.startsWith('scale') && isShrunk(sizes))
    );
  });

/** What hides an element by itself. */
const hidingRules: ReadonlyMap<string, ValueRule> = new Map<string, ValueRule>([
  ['display', isNone],
  ['visibility', isHiddenWord],
  ['content-visibility', isHiddenWord],
  ['opacity', isZero],
  ['font-size', isZero],
  ['color', isClear],
  ['clip', isCutOff],
  ['clip-path', isCutOff],
  ['transform', isTransformedAway],
  ['translate', isMovedAway],
  ['scale', isShrunk],
  ...['left', 'top', 'right', 'bottom', 'text-indent'].map((name) => [name, isOutside] as const),
  ...['margin', 'margin-left', 'margin-top', 'margin-right', 'margin-bottom'].map(
    (name) => [name, isFarBack] as const,
  ),
]);

/** The sizes that hide an element when they are zero and what is too large for it is cut off. */
const sizes: ReadonlySet<string> = new Set(['height', 'max-height', 'max-width', 'width']);

/**
 * Says whether a style hides its element from every reader (F50, task 1907).
 *
 * @remarks
 * One thing that hides is enough, whatever else the style says: too little is better than a note in public. A style with a backslash
 * is written in codes, and is taken for one that hides.
 *
 * @param written - the value of the attribute `style`, as it was typed.
 * @returns whether nobody sees the element.
 */
export function isHidingStyle(written: string): boolean {
  const style = removeComments(decodeCharacters(written)).toLowerCase();
  if (style.includes('\\')) return true;
  const declarations = style.split(';').map(toDeclaration);
  const isCut = declarations.some(
    ({ property, value }) => property.startsWith('overflow') && /hidden|clip/.test(value),
  );
  return declarations.some(
    ({ property, value }) =>
      hidingRules.get(property)?.(value) === true ||
      (isCut && sizes.has(property) && isZero(value)),
  );
}

/** @returns a style without its comments. One without an end goes to the end of the style. */
function removeComments(style: string): string {
  const [first = '', ...others] = style.split('/*');
  const seen = others.map((part) => {
    const end = part.indexOf('*/');
    return end === -1 ? '' : part.slice(end + 2);
  });
  return [first, ...seen].join('');
}

function toDeclaration(text: string): IDeclaration {
  const [property = '', ...rest] = text.split(':');
  const [value = ''] = rest.join(':').split('!');
  return { property: property.trim(), value: value.trim() };
}

/** @returns the parts of a value: `translate(0, 5px)` has three. */
function splitWords(value: string): string[] {
  return value.split(/[\s,()/]/).filter((word) => word !== '');
}
