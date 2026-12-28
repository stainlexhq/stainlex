import rehypeParse from 'rehype-parse';
import { unified } from 'unified';

const parser = unified().use(rehypeParse, { fragment: true });

type HastNode =
  ReturnType<typeof parser.parse> | ReturnType<typeof parser.parse>['children'][number];

/** One element of a page, as a browser reads it. */
export interface IHtmlElement {
  /** The tag, lower case. */
  readonly tag: string;
  /** The attributes by their HTML property name: `href`, `onError`, `ariaLabel`. */
  readonly attributes: Readonly<Record<string, string>>;
  /** All the text inside it. */
  readonly text: string;
}

/** Reads the text of a node. */
function readText(node: HastNode): string {
  if (node.type === 'text') {
    return node.value;
  }
  return 'children' in node ? node.children.map(readText).join('') : '';
}

/**
 * Parses HTML as a browser does and lists its elements in document order.
 *
 * @param html - a page or a fragment.
 * @returns the elements.
 */
export function listHtmlElements(html: string): IHtmlElement[] {
  const elements: IHtmlElement[] = [];
  const visit = (node: HastNode): void => {
    if (node.type === 'element') {
      const attributes = Object.fromEntries(
        Object.entries(node.properties).map(([name, value]) => [name, String(value)]),
      );
      elements.push({ tag: node.tagName, attributes, text: readText(node) });
    }
    if ('children' in node) {
      node.children.forEach(visit);
    }
  };
  visit(parser.parse(html));
  return elements;
}
