import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import {
  type IHtmlElement,
  listHtmlElements,
} from '../../packages/targets/docs/src/test-support/html-elements.spec-support.ts';

/** A stand-in for the host the site is served from, to resolve links against. */
const siteOrigin = 'https://site.invalid';

/** The elements a browser loads by itself when it shows a page. */
const loadingTags = ['script', 'img', 'iframe', 'source', 'video', 'audio', 'embed'];

/** The `rel` values of a `<link>` that a browser loads by itself. */
const loadingRelations = /stylesheet|icon|preload|prefetch|manifest/u;

/** A fenced code block of a Markdown file: what looks like a link in it is part of a sample. */
const fencePattern = /^ *(`{3,}|~{3,}).*?^ *\1/gmsu;

/** The target of a Markdown link or image. */
const markdownLinkPattern = /\]\(<?([^)>\s]+)>?(?: "[^"]*")?\)/gu;

/** The target of a Markdown reference link, on the line that defines the reference. */
const referenceLinkPattern = /^ {0,3}\[[^\]\n]+\]:[ \t]*<?([^>\s]+)>?/gmu;

/** The target of a raw HTML link in a Markdown file. */
const rawLinkPattern = /<a\s[^>]*?\bhref=(["'])(.*?)\1/gu;

/** One built site, read once. */
export interface IBuiltSite {
  /** Every file, as a POSIX path below `dist/`. */
  readonly files: ReadonlySet<string>;
  /** The elements of every HTML page, by the page's path. */
  readonly pages: ReadonlyMap<string, readonly IHtmlElement[]>;
  /** The text of every Markdown twin and `llms.txt`, by path. */
  readonly markdown: ReadonlyMap<string, string>;
}

/** One link of a built site. */
interface ISiteLink {
  /** The file that holds it. */
  readonly path: string;
  /** What it points to, as written. */
  readonly target: string;
}

/**
 * Reads a built site.
 *
 * @param distDirectory - what `astro build` wrote.
 */
export function readBuiltSite(distDirectory: string): IBuiltSite {
  const files = readdirSync(distDirectory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(distDirectory.length + 1))
    .map((path) => path.split(sep).join('/'));
  const read = (path: string): string => readFileSync(join(distDirectory, path), 'utf8');
  return {
    files: new Set(files),
    pages: new Map(
      files
        .filter((path) => path.endsWith('.html'))
        .map((path) => [path, listHtmlElements(read(path))]),
    ),
    markdown: new Map(
      files.filter((path) => /\.(md|txt)$/u.test(path)).map((path) => [path, read(path)]),
    ),
  };
}

/**
 * Finds every link of a site, its pages, twins and `llms.txt`, that leads to nothing in it: a file that is not
 * there, an address outside the base path, or an anchor the page does not have.
 *
 * @param site - the site.
 * @param base - the base path it was built for: empty, or for example `/docs`.
 * @param foreignTargets - targets that are not the site's own, from `listRootRelativeLinks` of the spec.
 * @returns each broken link once, as `<target> in <first file>`, and how many files hold it.
 */
export function findBrokenLinks(
  site: IBuiltSite,
  base: string,
  foreignTargets: ReadonlySet<string>,
): string[] {
  const holders = new Map<string, string[]>();
  for (const { path, target } of listLinks(site)) {
    const isForeign =
      foreignTargets.has(target) ||
      (target.startsWith(`${base}/`) && foreignTargets.has(target.slice(base.length)));
    if (!isForeign && !isInternalTargetFound(site, base, path, target)) {
      holders.set(target, [...(holders.get(target) ?? []), path]);
    }
  }
  return [...holders].map(
    ([target, paths]) => `${target} in ${paths[0] ?? ''} (${String(paths.length)} files)`,
  );
}

/** Lists every link and source of the pages, and every link of the Markdown files. */
function listLinks(site: IBuiltSite): ISiteLink[] {
  const inPages = [...site.pages].flatMap(([path, elements]) =>
    elements
      .flatMap(({ attributes }) => [attributes.href, attributes.src])
      .flatMap((target) => (target === undefined ? [] : [{ path, target }])),
  );
  const inMarkdown = [...site.markdown].flatMap(([path, text]) =>
    listMarkdownTargets(text.replace(fencePattern, '')).map((target) => ({ path, target })),
  );
  return [...inPages, ...inMarkdown];
}

/** Lists the targets of a Markdown text's links: inline ones and images, reference links and raw HTML links. */
function listMarkdownTargets(text: string): string[] {
  return [
    ...[...text.matchAll(markdownLinkPattern)].map(([, target = '']) => target),
    ...[...text.matchAll(referenceLinkPattern)].map(([, target = '']) => target),
    ...[...text.matchAll(rawLinkPattern)].map(([, , target = '']) => target),
  ];
}

/**
 * Lists the links of a spec's own text that start with `/`: they lead into the API's own site, which is not this
 * one, and the site can show them only as they are (wiki F45, "Limits").
 *
 * @param specText - the spec.
 */
export function listRootRelativeLinks(specText: string): Set<string> {
  const links = specText.matchAll(/(?:\]\(|href=\\?["'])(\/[^)\s"'\\]+)/gu);
  return new Set([...links].map(([, target = '']) => target));
}

/** Counts the links of the pages that lead into the site: a check of none proves nothing. */
export function countInternalLinks(site: IBuiltSite): number {
  return [...site.pages.values()]
    .flat()
    .filter(({ tag, attributes }) => tag === 'a' && attributes.href?.startsWith('/') === true)
    .length;
}

/**
 * Lists what the pages would load from another host.
 *
 * @param site - the site.
 */
export function listForeignLoads(site: IBuiltSite): string[] {
  return [...site.pages].flatMap(([path, elements]) =>
    elements
      .filter(
        ({ tag, attributes }) =>
          loadingTags.includes(tag) ||
          (tag === 'link' && loadingRelations.test(attributes.rel ?? '')),
      )
      .map(({ attributes }) => attributes.src ?? attributes.href ?? '')
      .filter((target) => new URL(target, siteOrigin).protocol !== 'data:')
      .filter((target) => new URL(target, siteOrigin).origin !== siteOrigin)
      .map((target) => `${target} in ${path}`),
  );
}

/** Says whether a link leads somewhere: to another site, or to a file and an anchor of this one. */
function isInternalTargetFound(
  site: IBuiltSite,
  base: string,
  fromPath: string,
  target: string,
): boolean {
  const pageUrl = `${siteOrigin}${base}/${fromPath.replace(/index\.html$/u, '')}`;
  const url = new URL(target, pageUrl);
  if (url.origin !== siteOrigin) {
    return true;
  }
  if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) {
    return false;
  }
  const path = decodeURIComponent(url.pathname.slice(base.length)).replace(/^\/|\/$/gu, '');
  const file = [path, path === '' ? 'index.html' : `${path}/index.html`].find((candidate) =>
    site.files.has(candidate),
  );
  if (file === undefined) {
    return false;
  }
  const anchor = decodeURIComponent(url.hash.slice(1));
  const elements = site.pages.get(file);
  return (
    anchor === '' ||
    elements === undefined ||
    elements.some(({ attributes }) => attributes.id === anchor)
  );
}
