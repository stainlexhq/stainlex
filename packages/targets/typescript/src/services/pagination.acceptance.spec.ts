import { rmSync } from 'node:fs';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { compileWithIsolatedModules } from '../test-support/typescript-compile.spec-support.js';
import {
  buildSdk,
  callList,
  cards,
  cardsFileOf,
  collect,
  context,
  expectCompiles,
  queryOf,
  startSdk,
  stubServer,
  temporaryDirectory,
  type IBuiltSdk,
  type ISearchBody,
  typeScriptWriter,
} from '../test-support/pagination.spec-support.js';
import {
  bodyCursorScheme,
  cursorIdScheme,
  cursorScheme,
  linkScheme,
  offsetScheme,
  pageNumberScheme,
  purpose,
  topLevelArrayScheme,
} from '../test-support/pagination-fixtures.spec-support.js';
import type { StubHandler } from './stub-server.spec-support.js';

beforeAll(async () => {
  await stubServer.start();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});
describe('F13 TypeScript: how a list pages, and which scheme pages it', () => {
  it('a cursor_id list of 25 items in pages of 10 takes 3 requests, after card_10 then card_20', async () => {
    const client = await startSdk(cursorIdScheme, ['list_cards: get /cards'], (request) => {
      const after = Number((queryOf(request, 'starting_after') ?? 'card_0').slice('card_'.length));
      const page = cards(after + 1, Math.min(after + 10, 25));
      return { body: { data: page, has_more: after + 10 < 25 } };
    });

    const ids = await collect(callList(client, 'listCards', { limit: 10 }));

    expect(ids).toEqual(cards(1, 25).map(({ id }) => id));
    expect(stubServer.received.map((request) => queryOf(request, 'starting_after'))).toEqual([
      null,
      'card_10',
      'card_20',
    ]);
    expect(stubServer.received.map((request) => queryOf(request, 'limit'))).toEqual([
      '10',
      '10',
      '10',
    ]);
  });

  it('a cursor page with has_more: false and 10 items stops after one request', async () => {
    const client = await startSdk(cursorScheme(), ['list_cards: get /cards'], () => ({
      body: { data: cards(1, 10), has_more: false, next_cursor: 'card_10' },
    }));

    const ids = await collect(callList(client, 'listCards'));

    expect(ids).toHaveLength(10);
    expect(stubServer.received).toHaveLength(1);
  });

  it('a cursor_url scheme with from_header: Link follows the header URL, and stops when it is absent', async () => {
    const client = await startSdk(linkScheme, ['list_cards: get /cards'], (request, origin) =>
      queryOf(request, 'page') === '2'
        ? { body: { data: cards(3, 4) } }
        : {
            body: { data: cards(1, 2) },
            headers: { link: `<${origin}/cards?page=2>; rel="next"` },
          },
    );

    const ids = await collect(callList(client, 'listCards', { limit: 2 }));

    expect(ids).toEqual(['card_1', 'card_2', 'card_3', 'card_4']);
    expect(stubServer.received.map(({ url }) => url)).toEqual(['/cards?limit=2', '/cards?page=2']);
  });

  it.each([
    [
      'a comma in the target',
      (origin: string): string => `<${origin}/cards?ids=1,2&page=2>; rel="next"`,
    ],
    [
      'two next links, after a prev one',
      (origin: string): string =>
        `<${origin}/cards?page=9>; rel="prev", <${origin}/cards?page=2>; rel="next", <${origin}/cards?page=7>; rel="next"`,
    ],
    [
      'next as one token of its rel list, after a rel that only starts with next',
      (origin: string): string =>
        `<${origin}/cards?page=9>; rel=nextfoo, <${origin}/cards?page=2>; rel="prev next"`,
    ],
    [
      'an unquoted next before another link',
      (origin: string): string =>
        `<${origin}/cards?page=2>; rel=next, <${origin}/cards?page=9>; rel="prev"`,
    ],
    ['a bare value', (origin: string): string => `${origin}/cards?page=2`],
  ])('a Link header with %s follows the first next target only', async (_case, toLink) => {
    const client = await startSdk(linkScheme, ['list_cards: get /cards'], (request, origin) =>
      queryOf(request, 'page') === '2'
        ? { body: { data: cards(3, 4) } }
        : { body: { data: cards(1, 2) }, headers: { link: toLink(origin) } },
    );

    const ids = await collect(callList(client, 'listCards', { limit: 2 }));

    expect(ids).toEqual(['card_1', 'card_2', 'card_3', 'card_4']);
    expect(stubServer.received.map((request) => queryOf(request, 'page'))).toEqual([null, '2']);
  });

  it.each([
    ['no next link', (origin: string): string => `<${origin}/cards?page=9>; rel="prev"`],
    [
      'only a rel that starts with next',
      (origin: string): string => `<${origin}/cards?page=9>; rel="nextfoo"`,
    ],
  ])('a Link header with %s stops after one request', async (_case, toLink) => {
    const client = await startSdk(linkScheme, ['list_cards: get /cards'], (_request, origin) => ({
      body: { data: cards(1, 2) },
      headers: { link: toLink(origin) },
    }));

    expect(await collect(callList(client, 'listCards', { limit: 2 }))).toEqual([
      'card_1',
      'card_2',
    ]);
    expect(stubServer.received).toHaveLength(1);
  });

  it('an empty first page stops at once, and continue_on_empty_items fetches the next', async () => {
    const stub: StubHandler = (request) =>
      queryOf(request, 'after') === null
        ? { body: { data: [], next_cursor: 'c2' } }
        : { body: { data: cards(1, 1), next_cursor: null } };
    const stopping = await startSdk(cursorScheme(), ['list_cards: get /cards'], stub);

    expect(await collect(callList(stopping, 'listCards'))).toEqual([]);
    expect(stubServer.received).toHaveLength(1);

    const continuing = await startSdk(
      cursorScheme(['    continue_on_empty_items: true']),
      ['list_cards: get /cards'],
      stub,
    );

    expect(await collect(callList(continuing, 'listCards'))).toEqual(['card_1']);
    expect(stubServer.received.map((request) => queryOf(request, 'after'))).toEqual([null, 'c2']);
  });

  it("list_cards and plain list, with no paginated key, return the only scheme's page; retrieve does not", async () => {
    const { model, files } = await buildSdk(cursorIdScheme, [
      'list_cards: get /cards',
      'list: get /cards',
      'retrieve: get /cards/{card_id}',
    ]);
    const methods = model.resources[0]?.methods ?? [];
    const source = cardsFileOf(files);

    expect(methods.map(({ name, pagination }) => [name, pagination?.schemeName ?? null])).toEqual([
      ['list_cards', 'cursor_id_page'],
      ['list', 'cursor_id_page'],
      ['retrieve', null],
    ]);
    expect(source).toContain('): PagePromise<CardsCursorIDPage, Card> {');
    expect(source).toContain("return this._client.getAPIList('/cards', CursorIDPage<Card>, {");
    expect(source).toContain(
      'retrieve(cardID: string, options?: RequestOptions): APIPromise<Card> {',
    );
    expectCompiles(files);
  });
});

describe('F13 TypeScript: Accept on a paginated call (T12, D5 M3)', () => {
  it('a page sent as application/scim+json asks for it in Accept on getAPIList', async () => {
    const { files } = await buildSdk(cursorIdScheme, ['list_scim: get /scim_cards']);
    const source = cardsFileOf(files);

    expect(source).toContain("return this._client.getAPIList('/scim_cards', CursorIDPage<Card>, {");
    expect(source).toContain(
      "headers: buildHeaders([{ Accept: 'application/scim+json' }, options?.headers])",
    );
    expectCompiles(files);
  });
});

describe('F13 TypeScript: page kinds, placement and manual control', () => {
  it('is_top_level_array reads the body as the items, and a fake page has no next page', async () => {
    const client = await startSdk(topLevelArrayScheme, ['list_all: get /all_cards'], () => ({
      body: cards(1, 3),
    }));

    const page = await callList(client, 'listAll');

    expect(page.getPaginatedItems().map(({ id }) => id)).toEqual(['card_1', 'card_2', 'card_3']);
    expect(page.hasNextPage()).toBe(false);
    expect(stubServer.received).toHaveLength(1);
  });

  it('a purpose on the wrong kind is Pagination/UnusedPurposeConfig, and nothing is written', async () => {
    const { diagnostics, files } = await buildSdk(
      [...linkScheme, `      offset: { type: integer, ${purpose('offset_count_param')} }`],
      ['list_cards: get /cards'],
    );

    expect(
      diagnostics
        .filter(({ code }) => code.startsWith('Pagination/'))
        .map(({ code, location }) => [code, location.config?.keyPath]),
    ).toEqual([
      [
        'Pagination/UnusedPurposeConfig',
        'pagination[0].response.offset.x-stainless-pagination-property.purpose',
      ],
    ]);
    expect(files).toEqual([]);
  });

  it('offset pages advance by the items received and stop at the total', async () => {
    const client = await startSdk(offsetScheme, ['list_cards: get /cards'], (request) => {
      const offset = Number(queryOf(request, 'offset') ?? '0');
      return { body: { data: cards(offset + 1, Math.min(offset + 4, 10)), total: 10 } };
    });

    expect(await collect(callList(client, 'listCards'))).toHaveLength(10);
    expect(stubServer.received.map((request) => queryOf(request, 'offset'))).toEqual([
      null,
      '4',
      '8',
    ]);
  });

  it('offset with continue_on_empty_items steps past an empty page by the page size, and stops when it has none (T43-c)', async () => {
    const continuingOffset = [
      ...offsetScheme.slice(0, 2),
      '    continue_on_empty_items: true',
      ...offsetScheme.slice(2, 4),
      `      limit: { type: integer, ${purpose('max_per_page')} }`,
      ...offsetScheme.slice(4),
    ];
    // A request past the sixth fails, so an SDK that re-requests one offset fails instead of hanging.
    const stub: StubHandler = (request) => {
      const offset = Number(queryOf(request, 'offset') ?? '0');
      const page = offset === 0 ? [] : cards(offset + 1, offset + 2);
      return stubServer.received.length > 6
        ? { body: { message: 'looping' }, status: 500 }
        : { body: { data: page, total: 4 } };
    };
    const sized = await startSdk(continuingOffset, ['list_cards: get /cards'], stub);

    expect(await collect(callList(sized, 'listCards', { limit: 2 }))).toEqual(['card_3', 'card_4']);
    expect(stubServer.received.map((request) => queryOf(request, 'offset'))).toEqual([null, '2']);

    const unsized = await startSdk(continuingOffset, ['list_cards: get /cards'], stub);

    expect(await collect(callList(unsized, 'listCards'))).toEqual([]);
    expect(stubServer.received.map((request) => queryOf(request, 'offset'))).toEqual([null]);
  });

  it('page_number pages count up from the request page and stop at the page count', async () => {
    const client = await startSdk(pageNumberScheme, ['list_cards: get /cards'], (request) => {
      const page = Number(queryOf(request, 'page') ?? '1');
      return { body: { data: cards(page * 2 - 1, page * 2), total_pages: 3 } };
    });

    expect(await collect(callList(client, 'listCards', { page: 1 }))).toHaveLength(6);
    expect(stubServer.received.map((request) => queryOf(request, 'page'))).toEqual(['1', '2', '3']);
  });

  it('param_location: body writes the next cursor into the JSON body', async () => {
    const client = await startSdk(
      bodyCursorScheme,
      ['search: { endpoint: post /cards/search, paginated: true }'],
      (request) =>
        (request.body as ISearchBody | null)?.cursor === undefined
          ? { body: { data: cards(1, 1), next_cursor: 'c2' } }
          : { body: { data: cards(2, 2), next_cursor: null } },
    );

    expect(await collect(callList(client, 'search', { name: 'x' }))).toEqual(['card_1', 'card_2']);
    expect(stubServer.received.map(({ method, url, body }) => [method, url, body])).toEqual([
      ['POST', '/cards/search', { name: 'x' }],
      ['POST', '/cards/search', { name: 'x', cursor: 'c2' }],
    ]);
  });

  it('exposes hasNextPage, getNextPage and iterPages, pages backwards from ending_before, and throws on getNextPage past the last page (contract 4)', async () => {
    const client = await startSdk(cursorIdScheme, ['list_cards: get /cards'], (request) => {
      const before = queryOf(request, 'ending_before');
      return before === 'card_7'
        ? { body: { data: cards(5, 6), has_more: true } }
        : { body: { data: cards(3, 4), has_more: false } };
    });

    const first = await callList(client, 'listCards', { ending_before: 'card_7' });
    const second = await first.getNextPage();

    expect(first.hasNextPage()).toBe(true);
    expect(second.getPaginatedItems().map(({ id }) => id)).toEqual(['card_3', 'card_4']);
    expect(second.hasNextPage()).toBe(false);
    await expect(second.getNextPage()).rejects.toThrow('No next page expected');
    expect(stubServer.received.map((request) => queryOf(request, 'ending_before'))).toEqual([
      'card_7',
      'card_5',
    ]);
    const pageSizes: number[] = [];
    for await (const page of first.iterPages()) {
      pageSizes.push(page.getPaginatedItems().length);
    }
    expect(pageSizes).toEqual([2, 2]);
  });

  it('every page kind compiles, with its generated tests, as both kinds of consumer (R35)', async () => {
    const { files } = await buildSdk(
      [
        ...cursorIdScheme,
        ...cursorScheme(),
        ...linkScheme,
        ...offsetScheme,
        ...pageNumberScheme,
        ...topLevelArrayScheme,
        ...bodyCursorScheme,
      ],
      [
        'list_cards: { endpoint: get /cards, paginated: cursor_id_page }',
        'list_by_cursor: { endpoint: get /cards, paginated: cursor_page }',
        'list_by_link: { endpoint: get /cards, paginated: link_page }',
        'list_by_offset: { endpoint: get /cards, paginated: offset_page }',
        'list_by_page: { endpoint: get /cards, paginated: numbered_page }',
        'list_all: get /all_cards',
        'search: { endpoint: post /cards/search, paginated: search_page }',
      ],
    );

    expect(files.map(({ path }) => path)).toContain('src/core/pagination.ts');
    expectCompiles(files);
  });

  // A consumer importing <pkg>/pagination resolves it through the built package's `exports` map,
  // under bundler and nodenext: artefacts' sdk-exports.acceptance.spec.ts (M2c task 105).
  it('src/pagination.ts re-exports the page machinery beside the page classes (T43-b)', async () => {
    const { files } = await buildSdk(cursorIdScheme, ['list_cards: get /cards']);

    const pagination = files.find(({ path }) => path === 'src/pagination.ts')?.content;

    expect(pagination).toContain("export * from './core/pagination';");
    expect(pagination).toContain('body: CursorIDPageResponse<Item>,');
  });

  it('a list that is not a GET goes through getAPIList, with method after the params and before the options (OA cf810ed5 vector-stores.ts:113-118)', async () => {
    const { files } = await buildSdk(bodyCursorScheme, [
      'search: { endpoint: post /cards/search, paginated: true }',
    ]);

    expect(cardsFileOf(files)).toMatch(
      /getAPIList\('\/cards\/search', SearchPage<Card>, \{\s*body,\s*method: 'post',\s*\.\.\.options\s*\}/,
    );
    expect(cardsFileOf(files)).not.toContain('requestAPIList');
  });

  it('the client namespace exports each page class, then its params and response types where written (AN client.ts:1089-1096)', async () => {
    const { files } = await buildSdk(
      [...cursorIdScheme, ...linkScheme, ...topLevelArrayScheme],
      ['list_cards: { endpoint: get /cards, paginated: cursor_id_page }'],
    );
    const client = files.find(({ path }) => path === 'src/client.ts')?.content ?? '';

    expect(client).toContain("import * as Pagination from './pagination';");
    expect(client).toContain(
      [
        '  export import CursorIDPage = Pagination.CursorIDPage;',
        '  export type CursorIDPageParams = Pagination.CursorIDPageParams;',
        '  export type CursorIDPageResponse<Item> = Pagination.CursorIDPageResponse<Item>;',
        '',
        '  export import LinkPage = Pagination.LinkPage;',
        '  export type LinkPageResponse<Item> = Pagination.LinkPageResponse<Item>;',
        '',
        '  export import SinglePage = Pagination.SinglePage;',
        '',
      ].join('\n'),
    );
    expect(client).not.toMatch(/LinkPageParams|SinglePageParams|SinglePageResponse/);
    expect(files.find(({ path }) => path === 'src/pagination.ts')?.content).not.toContain(
      '@deprecated',
    );
  });

  it('the client namespace compiles under isolatedModules, and names no type with export import (OD-56)', async () => {
    const { files } = await buildSdk(
      [...cursorIdScheme, ...linkScheme, ...topLevelArrayScheme],
      ['list_cards: { endpoint: get /cards, paginated: cursor_id_page }'],
    );
    const client = files.find(({ path }) => path === 'src/client.ts')?.content ?? '';
    const aliasedNames = [...client.matchAll(/export import (\w+) =/g)].map(([, name]) => name);

    expect(aliasedNames).toEqual(['CursorIDPage', 'LinkPage', 'SinglePage', 'Cards']);

    expect(compileWithIsolatedModules(files, temporaryDirectory)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('writes no hasNextPage override for continue_on_empty_items without a stop field, and one with', async () => {
    const continuing = (scheme: readonly string[]): string[] => [
      ...scheme.slice(0, 2),
      '    continue_on_empty_items: true',
      ...scheme.slice(2),
    ];
    const unstoppable = await buildSdk(continuing(pageNumberScheme.slice(0, -1)), [
      'list_cards: get /cards',
    ]);
    const stoppable = await buildSdk(continuing(pageNumberScheme), ['list_cards: get /cards']);
    const pagesOf = async (built: IBuiltSdk): Promise<string> =>
      (await typeScriptWriter.write(built.model, context)).find(
        ({ path }) => path === 'src/pagination.ts',
      )?.content ?? '';

    expect(unstoppable.diagnostics.map(({ code }) => code)).toContain('Config/NotYetHonoured');
    expect(await pagesOf(unstoppable)).toContain('class NumberedPage');
    expect(await pagesOf(unstoppable)).not.toContain('override hasNextPage');
    expect(await pagesOf(stoppable)).toContain('override hasNextPage');
  });
});

describe('F13 TypeScript: the <Items>Page alias and max_per_page (Task 54)', () => {
  it('cards.list returns PagePromise<CardsCursorIDPage, Card>, the file declares export type CardsCursorIDPage = CursorIDPage<Card> once for two list methods', async () => {
    const { files } = await buildSdk(cursorIdScheme, [
      'list_cards: get /cards',
      'list: get /cards',
    ]);
    const source = cardsFileOf(files);

    expect(source.match(/export type CardsCursorIDPage =/g)).toHaveLength(1);
    expect(source).toContain('): PagePromise<CardsCursorIDPage, Card> {');
    expect(source).toContain('export type CardsCursorIDPage = CursorIDPage<Card>;');
    expectCompiles(files);
  });

  it('the alias is exported from the resource namespace and the index', async () => {
    const { files } = await buildSdk(cursorIdScheme, ['list_cards: get /cards']);
    const index = files.find(({ path }) => path === 'src/resources/index.ts')?.content;

    expect(cardsFileOf(files)).toMatch(/export \{[^}]*type CardsCursorIDPage as CardsCursorIDPage/);
    expect(index).toContain('type CardsCursorIDPage');
  });

  it('an inline item takes the response name in place of the list body, with its alias after it', async () => {
    const { files } = await buildSdk(cursorIdScheme, ['list_things: get /things']);
    const source = cardsFileOf(files);

    expect(source).toMatch(/export interface CardListThingsResponse \{\s+id\?: string;/);
    expect(source).toContain('ResponsesCursorIDPage = CursorIDPage<CardListThingsResponse>;');
    expect(source).toContain('<CardListThingsResponsesCursorIDPage, CardListThingsResponse> {');
    expectCompiles(files);
  });

  it('a clash with a declared model raises Model/GeneratedNameClash and writes no alias', async () => {
    const { diagnostics, files } = await buildSdk(
      cursorIdScheme,
      ['list_cards: get /cards'],
      'card: Card, cards_cursor_id_page: CardsCursorIDPage',
    );

    expect(
      diagnostics.filter(({ code }) => code === 'Model/GeneratedNameClash').map((d) => d.severity),
    ).toEqual(['error']);
    expect(files).toEqual([]);
  });

  it("a max_per_page field's doc starts with 'The most items one page can hold.'", async () => {
    const sizedOffset = [
      ...offsetScheme.slice(0, 4),
      `      limit: { type: integer, ${purpose('max_per_page')} }`,
      ...offsetScheme.slice(4),
    ];
    const { files } = await buildSdk(sizedOffset, ['list_by_offset: get /cards']);
    const source = files.find(({ path }) => path === 'src/pagination.ts')?.content ?? '';

    expect(source).toMatch(/\* The most items one page can hold\.\n\s*\*\/\n\s*limit\?: number;/);
  });

  it('a list method of the client declares its alias in top-level.ts, with a type-only import of the page class', async () => {
    const { files } = await buildSdk(
      cursorIdScheme,
      ['retrieve: get /cards/{card_id}'],
      'card: Card',
      ['  $client:', '    methods:', '      list_all: get /cards'],
    );
    const topLevel = files.find(({ path }) => path === 'src/resources/top-level.ts')?.content ?? '';

    expect(topLevel).toContain('export type CardsCursorIDPage = CursorIDPage<Card>;');
    expect(topLevel).toMatch(
      /import type \{ CursorIDPage, CursorIDPageParams \} from '..\/pagination/,
    );
    expectCompiles(files);
  });
});
