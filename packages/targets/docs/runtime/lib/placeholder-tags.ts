import type { DescriptionTree, IRawHtmlPiece } from '../interfaces/i-raw-html-piece.js';

/**
 * Every element HTML has or had, with the two foreign ones a page may hold. A tag with any other name is no markup:
 * the writer of a spec meant a placeholder, such as `/accounts/<id>`, or a type, such as `list<string>`.
 */
const htmlElementNames: ReadonlySet<string> = new Set(
  (
    'a abbr acronym address applet area article aside audio b base basefont bdi bdo bgsound big blink blockquote ' +
    'body br button canvas caption center cite code col colgroup data datalist dd del details dfn dialog dir div dl ' +
    'dt em embed fieldset figcaption figure font footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr ' +
    'html i iframe img input ins kbd label legend li link main map mark marquee math menu meta meter nav nobr ' +
    'noembed noframes noscript object ol optgroup option output p param picture plaintext pre progress q rb rp rt ' +
    'rtc ruby s samp script search section select slot small source span strike strong style sub summary sup svg ' +
    'table tbody td template textarea tfoot th thead time title tr track tt u ul var video wbr xmp'
  ).split(' '),
);

/** Elements that are never closed and break a line: markup wherever they stand. */
const breakTags: ReadonlySet<string> = new Set(['br', 'hr', 'wbr']);

/** One tag: the slash of a closing one, its name, and its attributes. A `>` inside a quoted value does not end it. */
const tagPattern = /<(\/?)([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/giu;

/** The characters before a value in a path or a query, where a lone tag is a placeholder. */
const valueMarks: ReadonlySet<string> = new Set(['/', '=']);

/**
 * Lists the raw HTML below a node, in document order.
 *
 * @param parent - the root, or an element.
 * @returns the pieces.
 */
function listRawPieces(parent: Pick<DescriptionTree, 'children'>): IRawHtmlPiece[] {
  let before = '';
  return parent.children.flatMap((child) => {
    const pieces = child.type === 'raw' ? [{ node: child, before }] : [];
    before = child.type === 'raw' || child.type === 'text' ? child.value.slice(-1) : '';
    return child.type === 'element' ? listRawPieces(child) : pieces;
  });
}

/**
 * Keeps what a reader would lose: a tag that is a placeholder and not markup becomes text. It is one
 * - when no HTML element has its name: `<id>`, `Array<Foo>`;
 * - or when it is a lone opening tag, without attributes and never closed, that either would be dropped
 *   (`the <address> of it`) or stands where a path or a query has a value (`/files/<a>`).
 *
 * It runs before the raw HTML is parsed, and only takes markup away: the sanitiser still has the last word.
 *
 * @param keptTags - the tags the sanitiser keeps.
 * @returns the transformer.
 */
export function keepPlaceholders(keptTags: ReadonlySet<string>): (tree: DescriptionTree) => void {
  return (tree) => {
    const pieces = listRawPieces(tree);
    const closedTags = new Set(
      pieces.flatMap(({ node }) =>
        [...node.value.matchAll(tagPattern)]
          .filter(([, slash]) => slash === '/')
          .map(([, , name = '']) => name.toLowerCase()),
      ),
    );
    const isPlaceholder = (slash: string, tag: string, rest: string, before: string): boolean => {
      if (!htmlElementNames.has(tag)) {
        return true;
      }
      const isLoneOpening = slash === '' && rest.trim() === '' && !closedTags.has(tag);
      const isLost = !keptTags.has(tag) || valueMarks.has(before);
      return isLoneOpening && isLost && !breakTags.has(tag);
    };
    for (const { node, before } of pieces) {
      const raw = node.value;
      node.value = raw.replace(
        tagPattern,
        (tag: string, slash: string, name: string, rest: string, offset: number) =>
          isPlaceholder(
            slash,
            name.toLowerCase(),
            rest,
            offset === 0 ? before : raw.charAt(offset - 1),
          )
            ? tag.replaceAll('<', '&lt;')
            : tag,
      );
    }
  };
}
