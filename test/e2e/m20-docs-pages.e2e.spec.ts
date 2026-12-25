import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureSdkJson } from '../../packages/sdk-json/test/fixture-sdk-json.ts';
import {
  addHostileResource,
  hostileMarker,
  hostileResourceName,
} from '../../packages/targets/docs/src/test-support/hostile-sdk-json.spec-support.ts';
import {
  type IHtmlElement,
  listHtmlElements,
} from '../../packages/targets/docs/src/test-support/html-elements.spec-support.ts';
import {
  buildDocsSite,
  isCi,
  readTextTree,
  requireSeededStore,
  storeDirectory,
  writeDocsSite,
} from './docs-site-e2e-support.ts';

const skipUnseeded = storeDirectory === undefined && !isCi;

/** The languages the fixture is built for, with HTTP. */
const languages = ['typescript', 'python', 'go', 'http'];

/** The names a page's own client code would hold if the description stack were shipped to the browser. */
const buildOnlyMarkers = ['user-content-', 'clobberPrefix', 'allowDangerousHtml', 'mdast'];

/** Attributes whose value is a link or a source. */
const linkAttributes = ['href', 'src', 'action', 'formAction', 'xLinkHref'];

let siteRoot: string | undefined;
let pages = new Map<string, string>();

/** Reads a built page by its path under the site's base. */
function readPage(path: string): string {
  const html = pages.get(`${path}/index.html`);
  if (html === undefined) {
    throw new Error(`no page ${path}`);
  }
  return html;
}

/** Lists the elements of a page's main content. */
function listMainElements(path: string): IHtmlElement[] {
  const html = readPage(path);
  return listHtmlElements(html.slice(html.indexOf('<main'), html.indexOf('</main>') + 7));
}

/** Lists the texts of a page's elements with one tag. */
function listTexts(path: string, tag: string): string[] {
  return listMainElements(path)
    .filter((element) => element.tag === tag)
    .map(({ text }) => text.trim());
}

describe.skipIf(skipUnseeded)('the pages of the API reference (M20 task 1549)', () => {
  beforeAll(async () => {
    requireSeededStore();
    siteRoot = mkdtempSync(join(tmpdir(), 'stainlex-docs-pages-'));
    await writeDocsSite(siteRoot, addHostileResource(await buildFixtureSdkJson('declarations')));
    await buildDocsSite(siteRoot);
    pages = readTextTree(join(siteRoot, 'dist'));
  }, 900_000);

  afterAll(() => {
    if (siteRoot !== undefined) {
      rmSync(siteRoot, { recursive: true, force: true });
    }
  });

  it('renders the signature and trees in the shared field order', () => {
    const path = 'api/typescript/resources/accounts/methods/create';
    expect(listTexts(path, 'h2')).toEqual(['Signature', 'Parameters', 'Returns', 'Example']);
    expect(listTexts(path, 'pre')[0]).toBe(
      'create(body: AccountCreateParams, options?: RequestOptions): APIPromise<Account>',
    );
    const names = listMainElements(path)
      .filter(({ tag, attributes }) => tag === 'code' && attributes.className === 'name')
      .map(({ text }) => text);
    expect(names.slice(0, 5)).toEqual(['body', 'account_type', 'contacts', 'email', 'phone']);
    expect(listTexts(path, 'code')).toEqual(expect.arrayContaining(['minLength: 1', "'personal'"]));
  });

  it('shows curl and PowerShell on the HTTP page', () => {
    const path = 'api/resources/accounts/methods/create';
    expect(
      listMainElements(path)
        .filter(({ attributes }) => attributes.role === 'tab')
        .map(({ text }) => text.trim()),
    ).toEqual(['curl', 'PowerShell']);
    const [curl, powerShell] = listTexts(path, 'pre');
    expect(curl).toContain('curl ');
    expect(powerShell).toContain('Invoke-RestMethod');
  });

  it('switches language on the same stainlessPath', () => {
    const links = listMainElements('api/python/resources/accounts/methods/create').filter(
      ({ tag, attributes }) =>
        tag === 'a' && (attributes.href ?? '').endsWith('/accounts/methods/create/'),
    );
    expect(links.map(({ text }) => text.trim())).toEqual(['TypeScript', 'Python', 'Go', 'HTTP']);
    expect(links.map(({ attributes }) => attributes.ariaCurrent)).toEqual([
      undefined,
      'page',
      undefined,
      undefined,
    ]);
  });

  it('gives every reference page one h1 and no skipped heading level', () => {
    for (const path of pages.keys()) {
      if (path.startsWith('api/') && path.endsWith('/index.html') && !path.includes('/hostile/')) {
        const levels = listMainElements(path.replace(/\/index\.html$/u, ''))
          .filter(({ tag }) => /^h[1-6]$/u.test(tag))
          .map(({ tag }) => Number(tag.slice(1)));
        expect(
          levels.filter((level) => level === 1),
          path,
        ).toHaveLength(1);
        levels.reduce((previous, level) => {
          expect(level - previous, path).toBeLessThanOrEqual(1);
          return level;
        });
      }
    }
  });

  it('links only to pages and sections that exist', () => {
    const idsByPage = new Map(
      [...pages]
        .filter(([path]) => path.endsWith('index.html'))
        .map(([path, html]) => [
          `/docs/${path.replace(/index\.html$/u, '')}`,
          new Set([...html.matchAll(/ id="([^"]+)"/gu)].map(([, id]) => id)),
        ]),
    );
    const broken: string[] = [];
    for (const [path, html] of pages) {
      for (const [, page = '', id] of html.matchAll(
        / href="(\/docs\/api\/[^"#]*)(?:#([^"]*))?"/gu,
      )) {
        const ids = idsByPage.get(page);
        if (ids === undefined || (id !== undefined && !ids.has(id))) {
          broken.push(`${path}: ${page}#${id ?? ''}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it.each([
    ...languages.map((language) => (language === 'http' ? 'api' : `api/${language}`)),
    ...languages.flatMap((language) => {
      const resource = `${language === 'http' ? 'api' : `api/${language}`}/resources/${hostileResourceName}`;
      return [resource, `${resource}/methods/run`];
    }),
  ])('shows the hostile text of %s as text', (path) => {
    const elements = listHtmlElements(readPage(path));
    expect(elements.some(({ text }) => text.includes(hostileMarker))).toBe(true);
    for (const { tag, attributes, text } of elements) {
      expect(tag === 'script' && text.includes('window.pwned')).toBe(false);
      expect(Object.keys(attributes).filter((name) => /^on/iu.test(name))).toEqual([]);
      for (const name of linkAttributes) {
        expect(attributes[name] ?? '').not.toMatch(/^\s*(?:javascript|data|vbscript):/iu);
        expect(attributes[name] ?? '').not.toMatch(/pwned/u);
      }
    }
    expect(elements.filter(({ tag }) => tag === 'main')).toHaveLength(1);
    expect(elements.filter(({ tag }) => tag === 'footer').length).toBeGreaterThan(0);
  });

  it('ships no part of the description renderer to the browser', () => {
    const directory = join(siteRoot ?? '', 'dist');
    const scripts = readdirSync(directory, { recursive: true, encoding: 'utf8' }).filter(
      (path) => /\.m?js$/u.test(path) && !path.includes('pagefind'),
    );
    expect(scripts.length).toBeGreaterThan(0);
    const inlineScripts = [...pages.values()].flatMap((html) =>
      [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gu)].map(([, code = '']) => code),
    );
    const sources = [
      ...scripts.map((path) => readFileSync(join(directory, path), 'utf8')),
      ...inlineScripts,
    ];
    for (const marker of buildOnlyMarkers) {
      expect(sources.filter((source) => source.includes(marker))).toEqual([]);
    }
  });
});
