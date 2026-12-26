import process from 'node:process';

import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

import type { DescriptionFile } from '../interfaces/i-raw-html-piece.js';
import { keepPlaceholders } from './placeholder-tags.js';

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
 * Points a link or an image inside the site at its place: one that starts at the site's root goes below the base
 * path, unless it is there already, and one to a place inside the description follows the prefix the sanitiser puts on
 * ids.
 *
 * @param target - the link's or the image's target.
 * @param basePath - Astro's `base` without a trailing slash; empty for a site at the root of its host.
 * @returns the target.
 */
function resolveTarget(target: string, basePath: string): string {
  if (target.startsWith('#')) {
    return `#${defaultSchema.clobberPrefix ?? ''}${target.slice(1)}`;
  }
  const isBelowRoot = target.startsWith('/') && !target.startsWith('//');
  const isBelowBase = target === basePath || target.startsWith(`${basePath}/`);
  return isBelowRoot && !isBelowBase ? `${basePath}${target}` : target;
}

/**
 * Fits a description into a page: its headings start at level 3 and keep their order, and its links work under the
 * site's base path, which the file carries. It runs before the sanitiser, which has the last word.
 *
 * @returns the transformer.
 */
function fitDescriptionIntoPage(): (tree: HastRoot, file: DescriptionFile) => void {
  return (tree, { data }) => {
    const basePath = String(data.basePath);
    const elements = listElements(tree);
    const headings = elements.filter(({ tagName }) => /^h[1-6]$/u.test(tagName));
    const levels = headings.map(({ tagName }) => Number(tagName.slice(1)));
    const shift = firstHeadingLevel - levels.reduce((lowest, level) => Math.min(lowest, level), 6);
    headings.forEach((heading, index) => {
      const level = (levels[index] ?? firstHeadingLevel) + shift;
      heading.tagName = `h${String(Math.min(6, level))}`;
    });
    for (const { properties } of elements) {
      const { href, src } = properties;
      if (typeof href === 'string') {
        properties.href = resolveTarget(href, basePath);
      }
      if (typeof src === 'string') {
        properties.src = resolveTarget(src, basePath);
      }
    }
  };
}

/**
 * Markdown to HTML, with the raw HTML in it parsed as a browser does, a placeholder such as `<id>` kept as text, and
 * the whole sanitised as the last change.
 */
const descriptionProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true, clobberPrefix: '' })
  .use(keepPlaceholders, descriptionTags)
  .use(rehypeRaw)
  .use(fitDescriptionIntoPage)
  .use(rehypeSanitize, descriptionSchema)
  .use(rehypeStringify);

/**
 * Renders a description, or shows it as plain text when that fails: one nested thousands of levels deep overflows the
 * call stack, and must not stop the build of every other page.
 *
 * @param description - the description.
 * @param owner - the method or model it belongs to, which the warning names.
 * @param basePath - Astro's `base` without a trailing slash.
 * @returns the HTML.
 */
function renderOrEscape(description: string, owner: string, basePath: string): string {
  try {
    return String(
      descriptionProcessor.processSync({ value: description, data: { basePath } }),
    ).trim();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    process.emitWarning(
      `A description of ${JSON.stringify(owner)} is shown as plain text, because it cannot be rendered: ${reason}`,
      { code: 'Docs/DescriptionNotRendered' },
    );
    return `<p>${description.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</p>`;
  }
}

/** The HTML of every description rendered so far: a description is repeated on a page per language. */
const renderedDescriptions = new Map<string, string>();

/**
 * Renders a description from the user's spec, which is untrusted Markdown with raw HTML, to HTML that is safe to put
 * into a page: a short list of tags, no script, event handler or style, and links to `http`, `https` and `mailto`
 * only. Each distinct description is rendered once per build. This runs in the build, never in the browser.
 *
 * @param description - the description.
 * @param owner - the method or model it belongs to, for a warning about it.
 * @param baseUrl - `import.meta.env.BASE_URL`, which a link from the site's root is put below.
 * @returns the HTML; empty when nothing of the description is left.
 */
export function renderDescription(description: string, owner: string, baseUrl: string): string {
  const key = `${baseUrl}\n${description}`;
  const known = renderedDescriptions.get(key);
  if (known !== undefined) {
    return known;
  }
  const html = renderOrEscape(description, owner, baseUrl.replace(/\/$/u, ''));
  renderedDescriptions.set(key, html);
  return html;
}
