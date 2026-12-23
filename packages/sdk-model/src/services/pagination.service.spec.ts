import { paginationTypes } from '@stainlex/config';
import type { IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { PaginationKind } from '../enums/pagination-kind.enum.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** A cards API: a cursor-id list, a list with no page fields, and a retrieve. */
const cardsSpec = [
  'openapi: 3.0.3',
  'info: { title: Cards, version: 1.0.0 }',
  'paths:',
  '  /cards:',
  '    get:',
  '      parameters:',
  '        - { name: limit, in: query, schema: { type: integer } }',
  '        - { name: starting_after, in: query, schema: { type: string } }',
  '        - { name: after, in: query, schema: { type: string } }',
  '      responses:',
  '        "200":',
  '          description: A page of cards.',
  '          content:',
  '            application/json:',
  '              schema:',
  '                type: object',
  '                required: [data, has_more]',
  '                properties:',
  "                  data: { type: array, items: { $ref: '#/components/schemas/Card' } }",
  '                  has_more: { type: boolean }',
  '                  next_cursor: { type: string, nullable: true }',
  '  /cards/{card_id}:',
  '    get:',
  '      parameters:',
  '        - { name: card_id, in: path, required: true, schema: { type: string } }',
  '      responses:',
  '        "200":',
  '          description: A card.',
  '          content:',
  '            application/json:',
  "              schema: { $ref: '#/components/schemas/Card' }",
  'components:',
  '  schemas:',
  '    Card: { type: object, required: [id], properties: { id: { type: string } } }',
  '    CardsCursorIdPage: { type: object, properties: { id: { type: string } } }',
  '',
].join('\n');

/** A cursor-id scheme that fits `GET /cards`, indented as one item of `pagination`. */
const cursorIdScheme = [
  '  - name: cursor_id_page',
  '    type: cursor_id',
  '    request:',
  '      starting_after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_id_param } }',
  '    response:',
  '      data:',
  '        type: array',
  '        x-stainless-pagination-property: { purpose: items }',
  '        items:',
  '          type: object',
  '          properties:',
  '            id: { type: string, x-stainless-pagination-property: { purpose: cursor_item_id } }',
  '      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page } }',
];

/** A cursor scheme that also fits `GET /cards`. */
const cursorScheme = [
  '  - name: cursor_page',
  '    type: cursor',
  '    request:',
  '      after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }',
  '    response:',
  '      data: { type: array, x-stainless-pagination-property: { purpose: items } }',
  '      next_cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }',
];

/**
 * Builds the cards config.
 *
 * @param methods - the `cards` methods, each indented six spaces.
 * @param pagination - the `pagination` block's lines, or none.
 * @param models - the `cards` models, as the body of a flow mapping.
 * @param otherResources - more resources, as lines indented two spaces.
 * @returns the config.
 */
function cardsConfig(
  methods: readonly string[],
  pagination: readonly string[],
  models = 'card: Card',
  otherResources: readonly string[] = [],
): string {
  return [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    ...(pagination.length === 0 ? [] : ['pagination:', ...pagination]),
    'resources:',
    '  cards:',
    `    models: { ${models} }`,
    '    methods:',
    ...methods.map((method) => `      ${method}`),
    ...otherResources,
    'targets:',
    '  typescript: { package_name: acme }',
    '',
  ].join('\n');
}

/**
 * Finds one method of the `cards` resource.
 *
 * @param model - the SDK model.
 * @param name - the method's config name.
 * @returns the method.
 */
function methodOf(model: ISdkModel, name: string): IMethodModel {
  const method = model.resources
    .find((resource) => resource.name === 'cards')
    ?.methods.find((candidate) => candidate.name === name);
  if (method === undefined) {
    throw new Error(`cards.${name} was not built`);
  }
  return method;
}

/**
 * Lists the findings of one code family with where the config locates them.
 *
 * @param diagnostics - every finding.
 * @param pattern - the codes to keep.
 * @returns `[code, severity, config key path]` triples, in report order.
 */
function findingsOf(
  diagnostics: readonly IDiagnostic[],
  pattern: RegExp,
): Array<[string, string, string | undefined]> {
  return diagnostics
    .filter(({ code }) => pattern.test(code))
    .map(({ code, severity, location }) => [code, severity, location.config?.keyPath]);
}

const paginationFindings =
  /^(?:Pagination\/|Method\/(?:Matched|Paginated|ExpectedMatch)|Config\/(?:NotYetHonoured|SchemaViolation|UndocumentedKey)|OAS\/Extension)/;

describe('PaginationService: schemes (F13)', () => {
  it('reads a scheme into the SDK model: kind, location, flag and every purposed property', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards'],
        [...cursorIdScheme, '    continue_on_empty_items: true'],
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([]);
    expect(model.paginationSchemes).toHaveLength(1);
    const [scheme] = model.paginationSchemes;
    expect(scheme).toMatchObject({
      name: 'cursor_id_page',
      kind: PaginationKind.cursorId,
      description: null,
      paramLocation: ParameterLocation.query,
      continuesOnEmptyItems: true,
    });
    expect(
      scheme?.requestProperties.map(({ path, paginationPurpose }) => [path, paginationPurpose]),
    ).toEqual([[['starting_after'], 'next_cursor_id_param']]);
    expect(
      scheme?.responseProperties.map(({ path, paginationPurpose, isItemField }) => [
        path,
        paginationPurpose,
        isItemField,
      ]),
    ).toEqual([
      [['data'], 'items', false],
      [['id'], 'cursor_item_id', true],
      [['has_more'], 'has_next_page', false],
    ]);
  });

  it('accepts the single-scheme form, and reads from_header, is_top_level_array, required and param_location', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards'],
        [
          '  name: link_page',
          '  type: cursor_url',
          '  param_location: body',
          '  description: Pages linked by the Link header.',
          '  request:',
          '    limit: { type: integer, x-stainless-pagination-property: { purpose: max_per_page, required: true } }',
          '  response:',
          '    items: { type: array, x-stainless-pagination-property: { purpose: items, is_top_level_array: true } }',
          '    next: { type: string, x-stainless-pagination-property: { purpose: cursor_url_field, from_header: Link } }',
        ],
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([]);
    const [scheme] = model.paginationSchemes;
    expect(scheme).toMatchObject({
      name: 'link_page',
      kind: PaginationKind.cursorUrl,
      description: 'Pages linked by the Link header.',
      paramLocation: ParameterLocation.body,
    });
    expect(scheme?.requestProperties[0]).toMatchObject({ wireName: 'limit', isRequired: true });
    expect(
      scheme?.responseProperties.map(({ wireName, fromHeader, isTopLevelArray }) => [
        wireName,
        fromHeader,
        isTopLevelArray,
      ]),
    ).toEqual([
      ['items', null, true],
      ['next', 'Link', false],
    ]);
  });

  it.each([
    [
      'offset',
      [
        '      offset: { type: integer, x-stainless-pagination-property: { purpose: offset_count_param } }',
        '      limit: { type: integer, x-stainless-pagination-property: { purpose: max_per_page } }',
      ],
    ],
    [
      'page_number',
      [
        '      page: { type: integer, x-stainless-pagination-property: { purpose: page_number_param } }',
      ],
    ],
  ])(
    'raises Config/NotYetHonoured at continue_on_empty_items for a %s scheme with no stop field, and does not honour it',
    async (kind, request) => {
      const { model, diagnostics } = await buildInlineSdkModel(
        cardsSpec,
        cardsConfig(
          ['list_cards: get /cards'],
          [
            '  - name: counted_page',
            `    type: ${kind}`,
            '    continue_on_empty_items: true',
            '    request:',
            ...request,
            '    response:',
            '      data: { type: array, x-stainless-pagination-property: { purpose: items } }',
          ],
        ),
      );

      expect(findingsOf(diagnostics, paginationFindings)).toEqual([
        ['Config/NotYetHonoured', 'error', 'pagination[0].continue_on_empty_items'],
      ]);
      expect(model.paginationSchemes).toHaveLength(1);
      expect(model.paginationSchemes[0]?.continuesOnEmptyItems).toBe(false);
    },
  );

  it('honours continue_on_empty_items on an offset scheme whose response states a total', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards'],
        [
          '  - name: counted_page',
          '    type: offset',
          '    continue_on_empty_items: true',
          '    request:',
          '      offset: { type: integer, x-stainless-pagination-property: { purpose: offset_count_param } }',
          '    response:',
          '      data: { type: array, x-stainless-pagination-property: { purpose: items } }',
          '      total: { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }',
        ],
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([]);
    expect(model.paginationSchemes[0]?.continuesOnEmptyItems).toBe(true);
  });

  it('declares the six page kinds the config schema accepts, in the same order', () => {
    expect(Object.values(PaginationKind)).toEqual(paginationTypes);
  });

  it('raises Pagination/UnusedPurposeConfig for a purpose the scheme kind does not use', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards'],
        [
          ...cursorScheme,
          '      offset: { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }',
        ],
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      [
        'Pagination/UnusedPurposeConfig',
        'error',
        'pagination[0].response.offset.x-stainless-pagination-property.purpose',
      ],
    ]);
    expect(model.paginationSchemes).toEqual([]);
  });

  it('raises DuplicatePurpose, UnsupportedItemsSchemaType and ExpectedHasNextPageToBeBoolean at the property', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards'],
        [
          '  - name: broken_page',
          '    type: cursor',
          '    request:',
          '      after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }',
          '      before: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }',
          '    response:',
          '      data: { type: object, x-stainless-pagination-property: { purpose: items } }',
          '      more: { type: string, x-stainless-pagination-property: { purpose: has_next_page } }',
          '      next_cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }',
        ],
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      [
        'Pagination/DuplicatePurpose',
        'error',
        'pagination[0].request.before.x-stainless-pagination-property.purpose',
      ],
      ['Pagination/UnsupportedItemsSchemaType', 'error', 'pagination[0].response.data.type'],
      ['Pagination/ExpectedHasNextPageToBeBoolean', 'error', 'pagination[0].response.more.type'],
    ]);
  });

  it('raises Pagination/DuplicateName for a second scheme of one name, and keeps the first', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards'],
        [
          ...cursorIdScheme,
          ...cursorScheme.map((line) => line.replace('cursor_page', 'cursor_id_page')),
        ],
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      ['Pagination/DuplicateName', 'warning', 'pagination[1].name'],
    ]);
    expect(model.paginationSchemes.map(({ kind }) => kind)).toEqual([PaginationKind.cursorId]);
  });
});

describe('PaginationService: matching methods to schemes (F13)', () => {
  it('paginates list_cards and plain list by the only fitting scheme, with the item type, and leaves retrieve alone', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards', 'list: get /cards', 'retrieve: get /cards/{card_id}'],
        cursorIdScheme,
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([]);
    for (const name of ['list_cards', 'list']) {
      expect(methodOf(model, name).pagination).toEqual({
        schemeName: 'cursor_id_page',
        itemType: {
          kind: TypeReferenceKind.model,
          name: 'Card',
          isNullable: false,
          isEmptyObject: false,
        },
        itemName: 'Card',
        hasPageAlias: true,
      });
    }
    expect(methodOf(model, 'retrieve').pagination).toBeNull();
  });

  it('honours paginated: true on another name, and paginated: false on a list method', async () => {
    const { model } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        [
          'browse: { endpoint: get /cards, paginated: true }',
          'list_cards: { endpoint: get /cards, paginated: false }',
        ],
        cursorIdScheme,
      ),
    );

    expect(methodOf(model, 'browse').pagination?.schemeName).toBe('cursor_id_page');
    expect(methodOf(model, 'list_cards').pagination).toBeNull();
  });

  it('raises Method/MatchedMultiplePages when two schemes fit, and takes the first in config order', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(['list_cards: get /cards'], [...cursorScheme, ...cursorIdScheme]),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      ['Method/MatchedMultiplePages', 'warning', 'resources.cards.methods.list_cards'],
    ]);
    expect(methodOf(model, 'list_cards').pagination?.schemeName).toBe('cursor_page');
  });

  it('pins a scheme with paginated: <name>, so two fitting schemes raise nothing', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: { endpoint: get /cards, paginated: cursor_id_page }'],
        [...cursorScheme, ...cursorIdScheme],
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([]);
    expect(methodOf(model, 'list_cards').pagination?.schemeName).toBe('cursor_id_page');
  });

  it('raises PaginatedWithoutMatchingScheme and ExpectedMatchPaginationScheme when nothing fits', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        [
          'retrieve: { endpoint: "get /cards/{card_id}", paginated: true }',
          'fetch: { endpoint: "get /cards/{card_id}", paginated: cursor_id_page }',
        ],
        cursorIdScheme,
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      [
        'Method/PaginatedWithoutMatchingScheme',
        'warning',
        'resources.cards.methods.retrieve.paginated',
      ],
      [
        'Method/ExpectedMatchPaginationScheme',
        'warning',
        'resources.cards.methods.fetch.paginated',
      ],
    ]);
    expect(methodOf(model, 'retrieve').pagination).toBeNull();
  });

  it('raises Pagination/NotConfigured once when a list method meets a config with no scheme', async () => {
    const withList = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(['list_cards: get /cards', 'list: get /cards'], []),
    );
    const withoutList = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(['retrieve: get /cards/{card_id}'], []),
    );

    expect(findingsOf(withList.diagnostics, paginationFindings)).toEqual([
      ['Pagination/NotConfigured', 'note', 'resources.cards.methods.list_cards'],
    ]);
    expect(withList.model.paginationSchemes).toEqual([]);
    expect(findingsOf(withoutList.diagnostics, paginationFindings)).toEqual([]);
  });

  it('honours paginated in x-stainless-method rather than refusing it', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec.replace(
        '  /cards:\n    get:\n',
        '  /cards:\n    get:\n      x-stainless-method: { path: cards.browse, paginated: true }\n',
      ),
      cardsConfig(['retrieve: get /cards/{card_id}'], cursorIdScheme),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([]);
    expect(methodOf(model, 'browse').pagination?.schemeName).toBe('cursor_id_page');
  });
});

describe('PaginationService: fix round 1 (F13)', () => {
  it('refuses to page a list method whose response unwrap_response unwraps, naming F13 (T43-a)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(['list_cards: { endpoint: get /cards, unwrap_response: data }'], cursorIdScheme),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      ['Config/NotYetHonoured', 'error', 'resources.cards.methods.list_cards'],
    ]);
    expect(diagnostics.find(({ code }) => code === 'Config/NotYetHonoured')?.message).toContain(
      'pagination of an unwrapped response',
    );
    expect(methodOf(model, 'list_cards').pagination).toBeNull();
  });

  it('refuses paginated: true on a response settings.unwrap_response_fields unwraps, naming F13 (T43-a)', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(['browse: { endpoint: get /cards, paginated: true }'], cursorIdScheme).replace(
        'resources:',
        'settings: { unwrap_response_fields: [data], unwrap_multiproperty_response_fields: true }\nresources:',
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      ['Config/NotYetHonoured', 'error', 'resources.cards.methods.browse'],
    ]);
    const unwrapFinding = diagnostics.find(({ code }) => code === 'Config/NotYetHonoured');

    expect(unwrapFinding?.message).toContain('pagination of an unwrapped response is not honoured');
    expect(unwrapFinding?.detail).toBe('Owner: F13.');
  });

  it('treats pagination: [] as no pagination, so a list method raises Pagination/NotConfigured', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(['list_cards: get /cards'], ['  []']),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      ['Pagination/NotConfigured', 'note', 'resources.cards.methods.list_cards'],
    ]);
  });

  it('refuses a scheme that tags no field with the purpose its kind pages by', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards'],
        cursorScheme.filter((line) => !line.includes('next_cursor_field')),
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([
      ['Pagination/MissingProperty', 'error', 'pagination[0].response'],
    ]);
    expect(model.paginationSchemes).toEqual([]);
  });

  it("gives an alias its target method's page", async () => {
    const { model } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards', 'all_cards: { type: alias, to: list_cards }'],
        cursorIdScheme,
      ),
    );

    expect(methodOf(model, 'all_cards').pagination?.schemeName).toBe('cursor_id_page');
    expect(methodOf(model, 'all_cards').pagination).toEqual(
      methodOf(model, 'list_cards').pagination,
    );
  });
});

describe('PaginationService: fix round 2 (F13)', () => {
  it('raises nothing for a top-level-array scheme beside a list method whose object envelope is unwrapped (N1)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: { endpoint: get /cards, unwrap_response: data }'],
        [
          '  - name: single_page',
          '    type: fake_page',
          '    response:',
          '      items: { type: array, x-stainless-pagination-property: { purpose: items, is_top_level_array: true } }',
        ],
      ),
    );

    expect(findingsOf(diagnostics, paginationFindings)).toEqual([]);
    expect(methodOf(model, 'list_cards')).toMatchObject({
      pagination: null,
      responseEnvelopeProperty: 'data',
    });
    expect(model.paginationSchemes.map(({ name }) => name)).toEqual(['single_page']);
  });
});

describe('PaginationService: the page alias (F13)', () => {
  const twoSchemes = [...cursorIdScheme, ...cursorScheme];
  const aliasOf = (model: ISdkModel, name: string): boolean | undefined =>
    methodOf(model, name).pagination?.hasPageAlias;

  it('two fitting schemes for one method raise one Model/GeneratedNameClash for the winner only', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        ['list_cards: get /cards'],
        twoSchemes,
        'card: Card, cards_cursor_id_page: CardsCursorIdPage',
      ),
    );

    expect(findingsOf(diagnostics, /^Model\/GeneratedNameClash$/)).toEqual([
      ['Model/GeneratedNameClash', 'error', 'resources.cards.methods.list_cards'],
    ]);
  });

  it('two schemes for one item each name their own alias, so the same file holds both with no finding', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(
        [
          'list_cards: get /cards',
          'list_by_cursor: { endpoint: get /cards, paginated: cursor_page }',
        ],
        twoSchemes,
      ),
    );

    expect([aliasOf(model, 'list_cards'), aliasOf(model, 'list_by_cursor')]).toEqual([true, true]);
    expect(findingsOf(diagnostics, /^(?:Name\/Collision|Model\/GeneratedNameClash)$/)).toEqual([]);
  });

  it("an inferred name equal to the alias is a clash only in one of the method's families (M5c)", async () => {
    const draftsSpec = cardsSpec.replace(
      'components:\n',
      [
        '  /drafts:',
        '    post:',
        '      requestBody:',
        '        content:',
        '          application/json:',
        '            schema: { type: object, x-stainless-param: CardsCursorIDPage, properties: { id: { type: string } } }',
        "      responses: { '200': { description: ok } }",
        'components:',
        '',
      ].join('\n'),
    );
    const buildWithDrafts = (
      draftsResource: readonly string[],
    ): ReturnType<typeof buildInlineSdkModel> =>
      buildInlineSdkModel(
        draftsSpec,
        cardsConfig(['list_cards: get /cards'], cursorIdScheme, 'card: Card', draftsResource),
      );
    const nephew = await buildWithDrafts([
      '  archive:',
      '    subresources:',
      '      drafts:',
      '        methods:',
      '          create: post /drafts',
    ]);
    const sibling = await buildWithDrafts([
      '  drafts:',
      '    methods:',
      '      create: post /drafts',
    ]);

    expect([aliasOf(nephew.model, 'list_cards'), aliasOf(sibling.model, 'list_cards')]).toEqual([
      true,
      false,
    ]);
    expect(findingsOf(nephew.diagnostics, /^Model\/GeneratedNameClash$/)).toEqual([]);
    expect(findingsOf(sibling.diagnostics, /^Model\/GeneratedNameClash$/)).toEqual([
      ['Model/GeneratedNameClash', 'error', 'resources.cards.methods.list_cards'],
    ]);
  });

  it('another resource keeps its alias for the same item under another scheme, with no finding', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      cardsSpec,
      cardsConfig(['list_cards: get /cards'], twoSchemes, 'card: Card', [
        '  archive:',
        '    methods:',
        '      list_archived: { endpoint: get /cards, paginated: cursor_page }',
      ]),
    );
    const archived = model.resources.find(({ name }) => name === 'archive')?.methods[0];

    expect([aliasOf(model, 'list_cards'), archived?.pagination?.hasPageAlias]).toEqual([
      true,
      true,
    ]);
    expect(findingsOf(diagnostics, /^(?:Name\/Collision|Model\/GeneratedNameClash)$/)).toEqual([]);
  });
});

describe('PaginationService: an inline item (F7, F13)', () => {
  const skillsSpec = [
    'openapi: 3.0.3',
    'info: { title: Skills, version: 1.0.0 }',
    'paths:',
    '  /skills:',
    '    get:',
    '      parameters:',
    '        - { name: after, in: query, schema: { type: string } }',
    '      responses:',
    '        "200":',
    '          description: A page of skills.',
    '          content:',
    '            application/json:',
    '              schema:',
    '                type: object',
    '                required: [data, next_cursor]',
    '                properties:',
    '                  data:',
    '                    type: array',
    '                    items:',
    '                      type: object',
    '                      required: [id]',
    '                      properties:',
    '                        id: { type: string }',
    '                        source: { type: object, properties: { kind: { type: string } } }',
    '                  next_cursor: { type: string, nullable: true }',
    '',
  ].join('\n');
  const skillsConfig = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'pagination:',
    ...cursorScheme,
    'resources:',
    '  skills:',
    '    methods:',
    '      list: get /skills',
    'targets:',
    '  typescript: { package_name: acme }',
    '',
  ].join('\n');

  it('takes the response name in place of the list body, with its nested objects under it', async () => {
    const { model } = await buildInlineSdkModel(skillsSpec, skillsConfig);
    const list = model.resources.find(({ name }) => name === 'skills')?.methods[0];
    const itemType = list?.pagination?.itemType;

    expect(list?.responseTypeName).toBe('SkillListResponse');
    expect(list?.pagination).toMatchObject({ itemName: 'SkillListResponse', hasPageAlias: true });
    expect(itemType).toMatchObject({
      kind: TypeReferenceKind.object,
      nestedName: { parentNames: [], name: 'SkillListResponse' },
    });
    expect(
      itemType?.kind === TypeReferenceKind.object
        ? itemType.properties.map(({ type }) =>
            type.kind === TypeReferenceKind.object ? type.nestedName : null,
          )
        : [],
    ).toEqual([
      null,
      {
        parentNames: ['SkillListResponse'],
        name: 'Source',
        pathNames: ['Source'],
        isComponentRoot: false,
      },
    ]);
  });

  it('reports a nested-name collision in an inline item once', async () => {
    const clashing = skillsSpec.replace(
      'source: { type: object, properties: { kind: { type: string } } }',
      'source: { type: object, properties: { kind: { type: string } } }\n                        sources: { type: array, items: { type: object, properties: { kind: { type: string } } } }',
    );
    const { diagnostics } = await buildInlineSdkModel(clashing, skillsConfig);

    expect(findingsOf(diagnostics, /^Name\/Collision$/)).toHaveLength(1);
  });
});
