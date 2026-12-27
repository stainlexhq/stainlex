import rehypeParse from 'rehype-parse';
import rehypeRemark from 'rehype-remark';
import remarkGfm from 'remark-gfm';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';

const htmlParser = unified().use(rehypeParse);
/** `remark-gfm` writes the tables, task lists, strikethrough and footnotes that `remark-stringify` cannot. */
const markdownConverter = unified()
  .use(rehypeRemark)
  .use(remarkGfm)
  .use(remarkStringify, { bullet: '-', emphasis: '_' });

type HastRoot = ReturnType<typeof htmlParser.parse>;
type HastNode = HastRoot['children'][number];
type HastElement = Extract<HastNode, { type: 'element' }>;
type HastContent = HastElement['children'][number];

/** The classes of Starlight chrome inside the page body that carry no content: copy buttons, heading anchors, hidden labels. The `footer` (previous and next links) goes too. */
const chromeClasses = ['copy', 'sl-anchor-link', 'sr-only'];

/**
 * Lists an element's classes.
 *
 * @param element - the element.
 * @returns its class names.
 */
function classesOf(element: HastElement): string[] {
  const { className } = element.properties;
  return Array.isArray(className) ? className.map(String) : [];
}

/**
 * Finds the first element, depth first, that matches.
 *
 * @param node - where to search from, itself included.
 * @param matches - the test.
 * @returns the element, or `undefined`.
 */
function findElement(
  node: HastRoot | HastNode,
  matches: (element: HastElement) => boolean,
): HastElement | undefined {
  if (node.type === 'element' && matches(node)) {
    return node;
  }
  const children = 'children' in node ? node.children : [];
  for (const child of children) {
    const found = findElement(child, matches);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/**
 * Lists every element below a node, in document order, that matches.
 *
 * @param node - where to search from.
 * @param matches - the test.
 * @returns the elements.
 */
function findElements(
  node: HastRoot | HastNode,
  matches: (element: HastElement) => boolean,
): HastElement[] {
  const own = node.type === 'element' && matches(node) ? [node] : [];
  const children = 'children' in node ? node.children : [];
  return [...own, ...children.flatMap((child) => findElements(child, matches))];
}

/**
 * Reads the text of a node.
 *
 * @param node - the node.
 * @returns its text content.
 */
function textOf(node: HastContent): string {
  if (node.type === 'text') {
    return node.value;
  }
  return 'children' in node ? node.children.map(textOf).join('') : '';
}

/**
 * Rewrites an Expressive Code block as a plain `pre > code`: its lines are `div`s, so their text would run
 * together without the line breaks.
 *
 * @param pre - the `pre` element holding `ec-line` lines.
 * @returns the plain block.
 */
function toPlainCodeBlock(pre: HastElement): HastElement {
  const lines = findElements(pre, (element) => classesOf(element).includes('ec-line')).map(textOf);
  const language = pre.properties.dataLanguage;
  return {
    type: 'element',
    tagName: 'pre',
    properties: {},
    children: [
      {
        type: 'element',
        tagName: 'code',
        properties: typeof language === 'string' ? { className: [`language-${language}`] } : {},
        children: [{ type: 'text', value: lines.join('\n') }],
      },
    ],
  };
}

/**
 * Removes Starlight's chrome from page content and flattens its code blocks.
 *
 * @param nodes - the content's nodes.
 * @returns the cleaned nodes.
 */
function simplify(nodes: readonly HastContent[]): HastContent[] {
  return nodes.flatMap((node): HastContent[] => {
    if (node.type !== 'element') {
      return [node];
    }
    if (node.tagName === 'footer' || classesOf(node).some((name) => chromeClasses.includes(name))) {
      return [];
    }
    const hasCodeLines = findElement(node, (element) => classesOf(element).includes('ec-line'));
    if (node.tagName === 'pre' && hasCodeLines !== undefined) {
      return [toPlainCodeBlock(node)];
    }
    return [{ ...node, children: simplify(node.children) }];
  });
}

/**
 * Converts a built Starlight page to Markdown of its main content (the page's `main` element, which a page that opts out of search still has). The
 * source is the rendered HTML, never the MDX, so no import, JSX or Markdoc tag can leak into the twin.
 *
 * @param html - the page's HTML.
 * @returns the Markdown, or `undefined` when the page has no main content.
 */
export async function convertPageToMarkdown(html: string): Promise<string | undefined> {
  const body = findElement(htmlParser.parse(html), (element) => element.tagName === 'main');
  if (body === undefined) {
    return undefined;
  }
  const content: HastRoot = { type: 'root', children: simplify(body.children) };
  return markdownConverter.stringify(await markdownConverter.run(content));
}
