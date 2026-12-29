import { XMLParser, XMLValidator } from 'fast-xml-parser';

import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createStatusPageServices } from '../status-page.module.js';

/** An element of a feed, as a reader's program has it: every text is read, with its characters as they were. */
export interface IFeedElement {
  /** Its name, with its prefix. */
  name: string;
  /** Its attributes. */
  attributes: Record<string, string>;
  /** Its text, without that of the elements in it. */
  text: string;
  /** The elements in it, in their order. */
  children: IFeedElement[];
}

/** What the parser gives for one element: its attributes at `:@`, its content at its name, its text at `#text`. */
interface IParsedNode {
  ':@'?: Record<string, string>;
  [name: string]: IParsedNode[] | Record<string, string> | string | undefined;
}

/** @returns the text of each feed of a model, by its key. */
export function readFeedTexts(model: ISiteModel): ReadonlyMap<string, string> {
  return new Map(
    createStatusPageServices()
      .feeds.createFiles(model)
      .map(({ key, body }) => [key, new TextDecoder('utf-8', { fatal: true }).decode(body)]),
  );
}

/**
 * Reads a feed as a program does.
 *
 * @param text - the feed.
 * @returns its root element.
 * @throws Error when it is not XML.
 */
export function parseFeed(text: string): IFeedElement {
  const verdict = XMLValidator.validate(text);
  if (verdict !== true) throw new Error(`Not XML: ${verdict.err.msg}`);
  // The parser reads `&#39;` only along with HTML's names, and XML has just these.
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+);)/.test(text)) throw new Error('Not XML: a name of HTML.');
  const parser = new XMLParser({
    ...{ preserveOrder: true, ignoreDeclaration: true, ignoreAttributes: false },
    ...{ attributeNamePrefix: '', parseTagValue: false, trimValues: false, htmlEntities: true },
  });
  const [root] = toElements(parser.parse(text) as IParsedNode[]);
  if (root === undefined) throw new Error('The feed is empty.');
  return root;
}

/** @returns the elements in an element that have a name. */
export function findAll({ children }: IFeedElement, name: string): IFeedElement[] {
  return children.filter((child) => child.name === name);
}

/** @returns the only element with a name; throws when there is none or more than one. */
export function findOnly(parent: IFeedElement, name: string): IFeedElement {
  const [only, ...others] = findAll(parent, name);
  if (only === undefined || others.length > 0) {
    throw new Error(
      `<${parent.name}> has ${only === undefined ? 'no' : 'more than one'} <${name}>`,
    );
  }
  return only;
}

/** @returns the parser's nodes as elements. */
function toElements(nodes: readonly IParsedNode[]): IFeedElement[] {
  return nodes.flatMap((node) => {
    const name = Object.keys(node).find((key) => key !== ':@') ?? '#text';
    const content = node[name];
    if (!Array.isArray(content)) return [];
    const text = content
      .map((child) => child['#text'])
      .filter((part) => typeof part === 'string')
      .join('');
    return [{ name, attributes: node[':@'] ?? {}, text, children: toElements(content) }];
  });
}
