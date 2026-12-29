import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureSdkJson } from '../../packages/sdk-json/test/fixture-sdk-json.ts';
import type { IDocsSdkJson } from '../../packages/targets/docs/runtime/interfaces/i-docs-sdk-json.ts';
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

/**
 * Builds the document the pages show: every shape of a declaration, with the `x-stainless-examples` snippets and
 * responses that the SDKJSON fixture's spec has for the same method, `accounts.retrieve`, and the `items` resource of
 * the HTTP declaration fixture, for its defaults and errors.
 */
async function buildPagesSdkJson(): Promise<IDocsSdkJson> {
  const [declared, withExamples, withErrors] = await Promise.all([
    buildFixtureSdkJson('declarations'),
    buildFixtureSdkJson('sdk-json', ['typescript', 'python']),
    buildFixtureSdkJson('http-declarations', ['typescript']),
  ]);
  const path = '(resource) accounts > (method) retrieve';
  const snippets: Record<string, IDocsSdkJson['snippets'][string]> = { ...declared.snippets };
  for (const [key, byPath] of Object.entries(withExamples.snippets)) {
    const set = byPath[path];
    if (set !== undefined) {
      snippets[key] = { ...snippets[key], [path]: set };
    }
  }
  const decls = Object.fromEntries(
    Object.entries(declared.decls).map(([language, declarations]) => [
      language,
      { ...declarations, ...withErrors.decls[language] },
    ]),
  );
  return {
    ...declared,
    resources: { ...declared.resources, ...withErrors.resources },
    decls,
    snippets,
    snippetResponses: withExamples.snippetResponses,
  };
}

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

/**
 * Says whether the search index Pagefind wrote has a filter with exactly these values: a filter's file holds its name
 * and values in gzipped CBOR, where a short text is a length byte (`0x60` and up) and its characters.
 */
function hasSearchFilter(name: string, values: readonly string[]): boolean {
  const directory = join(siteRoot ?? '', 'dist/pagefind/filter');
  return readdirSync(directory).some((file) => {
    const index = gunzipSync(readFileSync(join(directory, file))).toString('latin1');
    return [name, ...values].every((text) =>
      index.includes(`${String.fromCharCode(0x60 + text.length)}${text}`),
    );
  });
}

/** Reads the scripts the site ships, without the search index's own files. */
function readClientScripts(): string[] {
  const directory = join(siteRoot ?? '', 'dist');
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.m?js$/u.test(path) && !path.startsWith('pagefind'))
    .map((path) => readFileSync(join(directory, path), 'utf8'));
}

/** Lists the texts of a page's elements with one tag. */
function listTexts(path: string, tag: string): string[] {
  return listMainElements(path)
    .filter((element) => element.tag === tag)
    .map(({ text }) => text.trim());
}

describe.skipIf(skipUnseeded)('the pages of the API reference (M20 tasks 1549, 1551)', () => {
  beforeAll(async () => {
    requireSeededStore();
    siteRoot = mkdtempSync(join(tmpdir(), 'stainlex-docs-pages-'));
    await writeDocsSite(siteRoot, addHostileResource(await buildPagesSdkJson()));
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

  it('shows both trees on the HTTP page, with the names on the wire', () => {
    const path = 'api/resources/accounts/methods/create';
    expect(listTexts(path, 'h2')).toEqual(['Authentication', 'Parameters', 'Returns', 'Example']);
    const names = listMainElements(path)
      .filter(({ tag, attributes }) => tag === 'code' && attributes.className === 'name')
      .map(({ text }) => text);
    expect(names.slice(0, 5)).toEqual(['body', 'account_type', 'contacts', 'email', 'phone']);
    expect(names).toEqual(expect.arrayContaining(['city', 'closed_at', 'zip_code']));
    expect(listTexts(path, 'code')).toEqual(
      expect.arrayContaining(['"personal"', 'map of string', 'array of object']),
    );
  });

  it('shows defaults, and each error with its class and its body', () => {
    const path = 'api/typescript/resources/items/methods/create';
    expect(listTexts(path, 'code')).toEqual(
      expect.arrayContaining(['default: "normal"', 'default: 1', 'default: ["new"]']),
    );
    expect(listTexts(path, 'h2')).toContain('Errors');
    const statuses = (page: string): string[] =>
      listTexts(page, 'h3').map((text) => text.replace(/\s+/gu, ' '));
    expect(statuses(path)).toEqual([
      '400 BadRequestError',
      '404 NotFoundError',
      '5XX InternalServerError',
      'default APIError',
    ]);
    const problem = listMainElements(path).find(
      ({ tag, text }) => tag === 'a' && text.trim() === 'Problem',
    );
    expect(problem?.attributes.href).toBe('/docs/api/typescript/resources/$shared/#model-problem');
    expect(statuses('api/resources/items/methods/create')).toEqual([
      '400',
      '404',
      '5XX',
      'default',
    ]);
    expect(listTexts('api/typescript/resources/items/methods/ping', 'h2')).not.toContain('Errors');
  });

  it('leaves out the section of a tree that is empty', () => {
    expect(listTexts('api/resources/accounts/methods/delete', 'h2')).toEqual([
      'Authentication',
      'Parameters',
      'Returns',
      'Example',
    ]);
    expect(listTexts('api/resources/items/methods/ping', 'h2')).not.toContain('Parameters');
  });

  it('shows the status and the media type of a response, and says when it has no body', () => {
    const listFlags = (path: string): string[] =>
      listMainElements(path)
        .filter(({ attributes }) => attributes.className === 'flags')
        .map(({ text }) => text.replace(/\s+/gu, ' ').trim());
    expect(listFlags('api/resources/items/methods/create')).toEqual(
      expect.arrayContaining(['Media type application/json', 'Status 201']),
    );
    expect(listFlags('api/resources/items/methods/ping')).toEqual(['Status 204']);
    expect(listTexts('api/resources/items/methods/ping', 'code')).toContain('no body');
  });

  it('shows the same rows and example responses in the Markdown twin', () => {
    for (const path of [
      'api/resources/accounts/methods/create',
      'api/go/resources/accounts/methods/create',
      'api/typescript/resources/accounts/methods/retrieve',
      'api/typescript/resources/items/methods/create',
    ]) {
      const twin = readFileSync(join(siteRoot ?? '', 'dist', path, 'index.md'), 'utf8');
      const rows = [...twin.matchAll(/^ *- \*\*`([^`]+)`\*\*/gmu)].map(([, name]) => name);
      const names = listMainElements(path)
        .filter(({ tag, attributes }) => tag === 'code' && attributes.className === 'name')
        .map(({ text }) => text);
      expect(rows, path).toEqual(names);
      expect(
        [...twin.matchAll(/^## (.+)$/gmu)].map(([, title]) => title),
        path,
      ).toEqual(listTexts(path, 'h2'));
    }
  });

  it('says which resource a method belongs to, in the heading and the browser tab', () => {
    const path = 'api/python/resources/accounts/methods/create';
    const [heading = ''] = listTexts(path, 'h1');
    expect(heading).toMatch(/^Accounts: create \(Python\)/iu);
    expect(readPage(path)).toContain(`<title>${heading}`);
  });

  it('opens a model in the body on every SDK page, with its required fields', () => {
    for (const language of ['typescript', 'go', 'python']) {
      const names = listMainElements(`api/${language}/resources/accounts/methods/create`)
        .filter(({ tag, attributes }) => tag === 'code' && attributes.className === 'name')
        .map(({ text }) => text.toLowerCase());
      expect(names, language).toEqual(expect.arrayContaining(['address', 'city', 'lines']));
    }
  });

  it('lists the models of a resource in its table of contents', () => {
    expect(readPage('api/python/resources/accounts')).toMatch(
      /<starlight-toc[\s\S]*href="#model-address"[\s\S]*<\/starlight-toc>/u,
    );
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

  it('tags every reference page with language and kind', () => {
    const referencePages = [...pages].filter(
      ([path]) => path.startsWith('api/') && path.endsWith('index.html'),
    );
    expect(referencePages.length).toBeGreaterThan(40);
    for (const [path, html] of referencePages) {
      const language =
        languages.find((candidate) => path.startsWith(`api/${candidate}/`)) ?? 'http';
      const kind = path.includes('/methods/')
        ? 'method'
        : path.includes('/resources/')
          ? 'resource'
          : 'overview';
      expect(html, path).toMatch(
        new RegExp(
          `data-pagefind-filter="[^"]+" data-language="${language}" data-kind="${kind}"`,
          'u',
        ),
      );
    }
    const guideLanguages = [
      ...readPage('guide').matchAll(
        /<meta data-pagefind-filter="language\[content\]" content="([^"]+)"/gu,
      ),
    ].map(([, language]) => language);
    expect(guideLanguages).toEqual(languages);
    expect(hasSearchFilter('kind', ['method', 'overview', 'resource'])).toBe(true);
    expect(hasSearchFilter('language', languages)).toBe(true);
  });

  it('links a skipped method to the languages that have it', () => {
    const path = 'api/python/resources/accounts/methods/import';
    const main = listMainElements(path);
    expect(main.some(({ text }) => text.includes('not available in the Python SDK'))).toBe(true);
    const links = main.filter(
      ({ tag, attributes }) => tag === 'li' && attributes.role === undefined,
    );
    expect(links.map(({ text }) => text.trim()).slice(-2)).toEqual(['TypeScript', 'HTTP']);
    expect(listTexts(path, 'h2')).toEqual([]);
    expect(listTexts('api/python/resources/accounts', 'li').join(' ')).toContain(
      'not available in the Python SDK',
    );
    expect(listTexts('api/typescript/resources/accounts/methods/import', 'h2')).toContain(
      'Example',
    );
  });

  it('shows an x-stainless-examples request and response', () => {
    const path = 'api/typescript/resources/accounts/methods/retrieve';
    expect(
      listMainElements(path)
        .filter(({ attributes }) => attributes.role === 'tab')
        .map(({ text }) => text.trim()),
    ).toEqual(['Default', 'Fetch a known account']);
    const programs = listTexts(path, 'pre');
    expect(programs).toContain("await client.accounts.retrieve('acc_known');");
    expect(programs.at(-1)).toContain('"id": "acc_known"');
    expect(listTexts(path, 'h3')).toContain('Fetch a known account');
  });

  it('pre-filters search to the current language', () => {
    expect(readPage('api/go/resources/accounts')).toMatch(
      /<stainlex-search-language[^>]* data-language="go"/u,
    );
    expect(readPage('guide')).not.toContain('stainlex-search-language');
    // The filter needs the search of a production build, and that Pagefind's own script names its checkboxes.
    expect(readPage('api/go/resources/accounts')).toContain('id="starlight__search"');
    expect(
      readClientScripts().some((source) =>
        /"type",\s*"checkbox"\)[^{}]{0,80}"name"/u.test(source.replaceAll('`', '"')),
      ),
    ).toBe(true);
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

  it('fails with Docs/RouteCollision for a guide under basePath', async () => {
    const guides = join(siteRoot ?? '', 'src/content/docs/api');
    mkdirSync(guides, { recursive: true });
    writeFileSync(join(guides, 'intro.md'), '---\ntitle: Intro\n---\n');
    try {
      await expect(buildDocsSite(siteRoot ?? '')).rejects.toThrow(
        /Docs\/RouteCollision: .*intro\.md/u,
      );
    } finally {
      rmSync(guides, { recursive: true, force: true });
    }
  }, 300_000);

  it('ships no part of the description renderer to the browser', () => {
    const scripts = readClientScripts();
    expect(scripts.length).toBeGreaterThan(0);
    const inlineScripts = [...pages.values()].flatMap((html) =>
      [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script[^>]*>/giu)].map(([, code = '']) => code),
    );
    const sources = [...scripts, ...inlineScripts];
    for (const marker of buildOnlyMarkers) {
      expect(sources.filter((source) => source.includes(marker))).toEqual([]);
    }
  });
});
