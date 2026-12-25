import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

/**
 * The tags a description may use. The schema below keeps those of them that `rehype-sanitize` allows by default, so
 * this list can only narrow it.
 */
const descriptionTags: ReadonlySet<string> = new Set(
  (
    'a b blockquote br code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i img input ins kbd li ol p pre q s ' +
    'samp section span strong sub summary sup table tbody td tfoot th thead tr ul var'
  ).split(' '),
);

/** The attributes any of those tags may carry, of the ones allowed by default. */
const commonAttributes: ReadonlySet<string> = new Set(
  'align alt checked colSpan dir id lang open rowSpan start title'.split(' '),
);

/** The protocols a link may use; a link without one, such as `/guide/`, stays. */
const linkProtocols: ReadonlySet<string> = new Set(['http', 'https', 'mailto']);

/** Elements removed with what is inside them: their content is not text for a reader. */
const strippedTags = ['iframe', 'math', 'noscript', 'script', 'style', 'svg', 'template', 'title'];

/**
 * What a description may hold: `rehype-sanitize`'s default schema with entries taken away and none added, apart from
 * `strip`, which removes more. Its id and name prefixing (`user-content-`) is untouched.
 */
const descriptionSchema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: (defaultSchema.tagNames ?? []).filter((tag) => descriptionTags.has(tag)),
  attributes: {
    ...defaultSchema.attributes,
    '*': (defaultSchema.attributes?.['*'] ?? []).filter(
      (attribute) => typeof attribute === 'string' && commonAttributes.has(attribute),
    ),
  },
  protocols: {
    ...defaultSchema.protocols,
    href: (defaultSchema.protocols?.href ?? []).filter((protocol) => linkProtocols.has(protocol)),
  },
  strip: [...new Set([...(defaultSchema.strip ?? []), ...strippedTags])],
};

/** The level a description's highest heading gets: below the page title and the page's own sections. */
const firstHeadingLevel = 3;

type HastRoot = Parameters<ReturnType<typeof rehypeSanitize>>[0];
type HastElement = Extract<HastRoot['children'][number], { type: 'element' }>;

/**
 * Lists every element below a node, in document order.
 *
 * @param node - the root, or an element.
 * @returns the elements.
 */
function listElements(node: HastRoot | HastElement): HastElement[] {
  return node.children.flatMap((child) =>
    child.type === 'element' ? [child, ...listElements(child)] : [],
  );
}

/**
 * Fits a description into a page: its headings start at level 3 and keep their order, and a link to a place inside
 * the description follows the prefix the sanitiser puts on ids. It runs before the sanitiser, which has the last word.
 *
 * @returns the transformer.
 */
function fitDescriptionIntoPage(): (tree: HastRoot) => void {
  return (tree) => {
    const elements = listElements(tree);
    const headings = elements.filter(({ tagName }) => /^h[1-6]$/u.test(tagName));
    const levels = headings.map(({ tagName }) => Number(tagName.slice(1)));
    const shift = firstHeadingLevel - levels.reduce((lowest, level) => Math.min(lowest, level), 6);
    headings.forEach((heading, index) => {
      const level = (levels[index] ?? firstHeadingLevel) + shift;
      heading.tagName = `h${String(Math.min(6, level))}`;
    });
    for (const { properties } of elements) {
      const { href } = properties;
      if (typeof href === 'string' && href.startsWith('#')) {
        properties.href = `#${defaultSchema.clobberPrefix ?? ''}${href.slice(1)}`;
      }
    }
  };
}

/** Markdown to HTML, with the raw HTML in it parsed as a browser does, then sanitised as the last change. */
const descriptionProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true, clobberPrefix: '' })
  .use(rehypeRaw)
  .use(fitDescriptionIntoPage)
  .use(rehypeSanitize, descriptionSchema)
  .use(rehypeStringify);

/** The HTML of every description rendered so far: a description is repeated on a page per language. */
const renderedDescriptions = new Map<string, string>();

/**
 * Renders a description from the user's spec, which is untrusted Markdown with raw HTML, to HTML that is safe to put
 * into a page: a short list of tags, no script, event handler or style, and links to `http`, `https` and `mailto`
 * only. Each distinct description is rendered once per build. This runs in the build, never in the browser.
 *
 * @param description - the description.
 * @returns the HTML; empty when nothing of the description is left.
 */
export function renderDescription(description: string): string {
  const known = renderedDescriptions.get(description);
  if (known !== undefined) {
    return known;
  }
  const html = String(descriptionProcessor.processSync(description)).trim();
  renderedDescriptions.set(description, html);
  return html;
}
