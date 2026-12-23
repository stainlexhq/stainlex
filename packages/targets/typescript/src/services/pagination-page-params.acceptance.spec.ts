import { rmSync } from 'node:fs';

import type { IOutputFile } from '@stainlex/writer-kit';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildSdk,
  cardsFileOf,
  expectCompiles,
  stubServer,
  temporaryDirectory,
} from '../test-support/pagination.spec-support.js';
import {
  bodyCursorScheme,
  cursorIdScheme,
  cursorScheme,
  purpose,
} from '../test-support/pagination-fixtures.spec-support.js';

beforeAll(async () => {
  await stubServer.start();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe('F13 TypeScript: a paginated method’s params extend its page params (AN models.ts ModelListParams)', () => {
  it('CardListCardsParams extends CursorIDPageParams and keeps only the fields the scheme does not declare', async () => {
    const { files } = await buildSdk(cursorIdScheme, ['list_cards: get /cards']);
    const source = cardsFileOf(files);
    const params =
      /export interface CardListCardsParams extends CursorIDPageParams \{([\s\S]*?)\n\}/.exec(
        source,
      )?.[1];

    expect(params).toBeDefined();
    expect(params).toContain('limit?: number;');
    expect(params).not.toContain('starting_after');
    expect(params).not.toContain('ending_before');
    expect(source).toMatch(/import \{[^}]*type CursorIDPageParams[^}]*\} from '\.\.\/pagination';/);
    expectCompiles(files);
  });

  it("a client list method's params in top-level.ts extend the page params too", async () => {
    const { files } = await buildSdk(
      cursorIdScheme,
      ['retrieve: get /cards/{card_id}'],
      'card: Card',
      ['  $client:', '    methods:', '      list_all: get /cards'],
    );
    const topLevel = files.find(({ path }) => path === 'src/resources/top-level.ts')?.content ?? '';

    expect(topLevel).toMatch(/export interface ListAllParams extends CursorIDPageParams \{/);
    expect(topLevel).toMatch(
      /import type \{[^}]*CursorIDPageParams[^}]*\} from '\.\.\/pagination';/,
    );
    expectCompiles(files);
  });

  it('a list method that is not paginated extends nothing', async () => {
    const { files } = await buildSdk(cursorIdScheme, [
      'list_cards: { endpoint: get /cards, paginated: false }',
    ]);

    expect(cardsFileOf(files)).toMatch(/export interface CardListCardsParams \{/);
  });
});

describe('F13 TypeScript: which page params a params type extends (223a fix round 1)', () => {
  const nullConsumer: IOutputFile = {
    path: 'src/null-cursor-consumer.ts',
    content: `import Acme from './index';\n\nexport const pages = new Acme({ baseURL: 'http://127.0.0.1:1' }).cards.listCards({ after: null });\n`,
  };

  it.each([
    ['nullable: true (AN PageCursorParams.page)', 'type: string, nullable: true'],
    ['an anyOf with a null variant (UNCONFIRMED)', "anyOf: [{ type: string }, { type: 'null' }]"],
  ])(
    'a request fragment marked %s writes `| null`, a required non-nullable response field is its type alone (OM-13), and a caller passing null compiles',
    async (_case, fragment) => {
      const hasMore = `      has_more: { type: boolean, ${purpose('has_next_page', ', required: true')} }`;
      const scheme = cursorScheme().map((line) =>
        line.includes('after:')
          ? `      after: { ${fragment}, ${purpose('next_cursor_param')} }`
          : line,
      );
      const { files } = await buildSdk(
        scheme.map((line) => (line.includes('has_more:') ? hasMore : line)),
        ['list_cards: get /cards'],
      );
      const pages = files.find(({ path }) => path === 'src/pagination.ts')?.content ?? '';

      expect(pages).toMatch(/export interface CursorPageParams \{\n\s*after\?: string \| null;/);
      expect(pages).toMatch(/next_cursor\?: string \| null;\n\s*has_more: boolean;\n\}/);
      expect(pages).toMatch(/\n\s*has_more: boolean;\n\n\s*constructor/);
      expectCompiles([...files, nullConsumer]);
    },
  );

  it('a method that lacks one of the scheme fields extends nothing and keeps its own fields', async () => {
    const { files } = await buildSdk(cursorIdScheme, ['list_things: get /things']);
    const source = cardsFileOf(files);

    expect(source).toMatch(
      /export interface CardListThingsParams \{\n\s*starting_after\?: string;/,
    );
    expect(source).not.toContain('CursorIDPageParams');
    expectCompiles(files);
  });

  it('a param_location: body scheme is extended by the body params, which leave out the cursor', async () => {
    const { files } = await buildSdk(bodyCursorScheme, [
      'search: { endpoint: post /cards/search, paginated: true }',
    ]);
    const params =
      /export interface CardSearchParams extends SearchPageParams \{([\s\S]*?)\n\}/.exec(
        cardsFileOf(files),
      )?.[1];

    expect(params).toContain('name?: string;');
    expect(params).not.toContain('cursor');
    expectCompiles(files);
  });

  it('a params type written as an intersection intersects the page params too', async () => {
    const { files } = await buildSdk(
      cursorScheme(),
      ['filter: { endpoint: post /cards/filtered, paginated: true }'],
      'card: Card, card_filter: CardFilter',
    );

    expect(cardsFileOf(files)).toMatch(
      /export type CardFilterParams = CursorPageParams &\s+CardFilter & \{/,
    );
    expectCompiles(files);
  });
});

describe('F13 TypeScript: a page item another resource declares (hotfix 0.1.4, U4)', () => {
  it('a subresource that pages over a cousin resource model imports that model and compiles', async () => {
    const { files } = await buildSdk(
      cursorIdScheme,
      ['retrieve: get /cards/{card_id}'],
      'card: Card',
      [
        '  holders:',
        '    models: { wallet_card_list: WalletCardList }',
        '    subresources:',
        '      wallets:',
        '        methods:',
        '          list: { endpoint: get /wallet_cards, paginated: true }',
      ],
    );
    const wallets =
      files.find(({ path }) => path === 'src/resources/holders/wallets.ts')?.content ?? '';

    expect(wallets).toContain('PagePromise<CardsCursorIDPage, Card>');
    expect(wallets).toMatch(/import type \{[^}]*Card[^}]*\} from '\.\.\/cards';/);
    expectCompiles(files);
  });
});
