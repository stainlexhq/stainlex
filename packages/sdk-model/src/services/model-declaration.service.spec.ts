import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

/**
 * A spec whose `LegacyAccount` is a copy of `Account` under another name, and whose `/inline`
 * response is a copy of it written inline.
 */
const specYaml = `openapi: 3.0.3
info: { title: Accounts API, version: 1.0.0 }
paths:
  /accounts/{id}:
    get:
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The account.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Account' }
  /legacy/{id}:
    get:
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The account, in its legacy schema.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/LegacyAccount' }
  /inline:
    get:
      responses:
        '200':
          description: The account, written inline.
          content:
            application/json:
              schema:
                type: object
                properties:
                  id: { type: string }
components:
  schemas:
    Account:
      type: object
      properties:
        id: { type: string }
    LegacyAccount:
      type: object
      properties:
        id: { type: string }
`;

/** The JSON pointer of the `/inline` response schema, as a `deduplicate` entry. */
const inlineResponseReference =
  '#/paths/~1inline/get/responses/200/content/application~1json/schema';

/**
 * Builds the accounts spec with one `account` model entry and the three methods.
 *
 * @param modelEntry - the value of `resources.accounts.models.account`, as YAML flow.
 * @returns the model and every finding.
 */
function buildWithAccountModel(modelEntry: string): Promise<IInlineBuild> {
  return buildInlineSdkModel(
    specYaml,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'resources:',
      '  accounts:',
      `    models: { account: ${modelEntry} }`,
      '    methods:',
      '      retrieve: get /accounts/{id}',
      '      legacy: get /legacy/{id}',
      '      inline: get /inline',
      '',
    ].join('\n'),
  );
}

/** Finds one method of the `accounts` resource. */
function findMethod(model: ISdkModel, name: string): IMethodModel | undefined {
  return model.resources
    .find((resource) => resource.name === 'accounts')
    ?.methods.find((method) => method.name === name);
}

/** Lists the code, severity and message of each finding with one of the codes. */
function listFindings(
  diagnostics: readonly IDiagnostic[],
  codes: readonly string[],
): Array<[string, DiagnosticSeverity, string]> {
  return diagnostics
    .filter(({ code }) => codes.includes(code))
    .map(({ code, severity, message }) => [code, severity, message]);
}

const accountReference = {
  kind: TypeReferenceKind.model,
  name: 'Account',
  isNullable: false,
  isEmptyObject: false,
};

describe('model keys: deduplicate and force_params_generation (F7)', () => {
  it('deduplicate [#/components/schemas/LegacyAccount] makes it render as Account', async () => {
    const { model, diagnostics } = await buildWithAccountModel(
      "{ openapi_uri: Account, deduplicate: ['#/components/schemas/LegacyAccount'] }",
    );

    expect(findMethod(model, 'legacy')?.responseType).toEqual(accountReference);
    expect(model.models.map(({ name }) => name)).toEqual(['Account']);
    expect(listFindings(diagnostics, ['Config/NotYetHonoured', 'Model/NotFound'])).toEqual([]);
  });

  it('deduplicate takes a bare schema name and the pointer of an inline copy, both rendered as the model (UNCONFIRMED forms)', async () => {
    const { model } = await buildWithAccountModel(
      `{ openapi_uri: Account, deduplicate: [LegacyAccount, '${inlineResponseReference}'] }`,
    );

    expect(findMethod(model, 'legacy')?.responseType).toEqual(accountReference);
    expect(findMethod(model, 'inline')?.responseType).toEqual(accountReference);
    expect(findMethod(model, 'retrieve')?.responseType).toEqual(accountReference);
  });

  it('a query-form deduplicate entry is Config/NotYetHonoured, and one that matches nothing is Model/NotFound', async () => {
    const { model, diagnostics } = await buildWithAccountModel(
      "{ openapi_uri: Account, deduplicate: ['$.components.schemas.LegacyAccount', components.schemas.LegacyAccount, Missing, '#/components/schemas/Gone'] }",
    );

    expect(listFindings(diagnostics, ['Config/NotYetHonoured', 'Model/NotFound'])).toEqual([
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'The model accounts.account lists $.components.schemas.LegacyAccount in deduplicate, which is a query that is not honoured yet, so it is left out.',
      ],
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'The model accounts.account lists components.schemas.LegacyAccount in deduplicate, which is a query that is not honoured yet, so it is left out.',
      ],
      [
        'Model/NotFound',
        DiagnosticSeverity.error,
        'The model accounts.account lists Missing in deduplicate, which names no schema, so it is left out.',
      ],
      [
        'Model/NotFound',
        DiagnosticSeverity.error,
        'The model accounts.account lists #/components/schemas/Gone in deduplicate, which names no schema, so it is left out.',
      ],
    ]);
    expect(findMethod(model, 'legacy')?.responseType).toMatchObject({
      kind: TypeReferenceKind.object,
    });
  });

  it('a deduplicate entry that points at a $ref is refused, naming the schema it refers to, and one that points at a node that is no schema is Model/NotFound', async () => {
    const { diagnostics } = await buildWithAccountModel(
      "{ openapi_uri: Account, deduplicate: ['#/paths/~1legacy~1{id}/get/responses/200/content/application~1json/schema', '#/paths/~1legacy~1{id}/get'] }",
    );

    expect(
      diagnostics
        .filter(({ code }) => ['Config/NotYetHonoured', 'Model/NotFound'].includes(code))
        .map(({ code, message, fix }) => [code, message, fix]),
    ).toEqual([
      [
        'Config/NotYetHonoured',
        'The model accounts.account lists #/paths/~1legacy~1{id}/get/responses/200/content/application~1json/schema in deduplicate, which is a $ref to #/components/schemas/LegacyAccount, not a schema, so it is left out.',
        'List the schema it refers to, #/components/schemas/LegacyAccount, in deduplicate.',
      ],
      [
        'Model/NotFound',
        'The model accounts.account lists #/paths/~1legacy~1{id}/get in deduplicate, which names no schema, so it is left out.',
        'List the schema by its #/components/schemas reference, its bare name or the JSON pointer of the copy.',
      ],
    ]);
  });

  it.each([["'#/components/schemas/Legacy%2525'"], ["'Legacy%25'"]])(
    'a deduplicate entry %s for a schema named Legacy%25 is percent-decoded once, so it matches',
    async (entry) => {
      const { model, diagnostics } = await buildInlineSdkModel(
        specYaml.replaceAll('LegacyAccount', 'Legacy%25'),
        [
          'organization: { name: acme }',
          'environments: { production: https://api.acme.example }',
          'resources:',
          '  accounts:',
          `    models: { account: { openapi_uri: Account, deduplicate: [${entry}] } }`,
          '    methods:',
          '      legacy: get /legacy/{id}',
          '',
        ].join('\n'),
      );

      expect(listFindings(diagnostics, ['Model/NotFound', 'Config/NotYetHonoured'])).toEqual([]);
      expect(findMethod(model, 'legacy')?.responseType).toEqual(accountReference);
    },
  );

  it('a deduplicate entry at a response that is a $ref is Model/NotFound, and its fix names no schema', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      specYaml.replace(
        'components:\n',
        [
          '  /shared:',
          '    get:',
          "      responses: { '200': { $ref: '#/components/responses/Shared' } }",
          'components:',
          '  responses:',
          '    Shared:',
          '      description: A shared response.',
          '',
        ].join('\n'),
      ),
      [
        'organization: { name: acme }',
        'environments: { production: https://api.acme.example }',
        'resources:',
        '  accounts:',
        "    models: { account: { openapi_uri: Account, deduplicate: ['#/paths/~1shared/get/responses/200'] } }",
        '    methods:',
        '      retrieve: get /accounts/{id}',
        '',
      ].join('\n'),
    );

    expect(
      diagnostics
        .filter(({ code }) => ['Config/NotYetHonoured', 'Model/NotFound'].includes(code))
        .map(({ code, fix }) => [code, fix]),
    ).toEqual([
      [
        'Model/NotFound',
        'List the schema by its #/components/schemas reference, its bare name or the JSON pointer of the copy.',
      ],
    ]);
  });

  it('a model whose own openapi_uri is an inline schema still covers only the $refs to it, so that inline response keeps its inferred type', async () => {
    const { model } = await buildWithAccountModel(`'${inlineResponseReference}'`);

    expect(model.models.map(({ name, specPointer }) => [name, specPointer])).toEqual([
      ['Account', inlineResponseReference.slice('#'.length)],
    ]);
    expect(findMethod(model, 'inline')?.responseType).toMatchObject({
      kind: TypeReferenceKind.object,
      properties: [expect.objectContaining({ wireName: 'id' })],
    });
  });

  it('a deduplicate entry naming the schema of a later model is Model/DuplicateDefinition on that model, and the first model holds its uses', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      [
        'organization: { name: acme }',
        'environments: { production: https://api.acme.example }',
        'resources:',
        '  accounts:',
        '    models:',
        '      account: { openapi_uri: Account, deduplicate: [LegacyAccount] }',
        '      legacy_account: LegacyAccount',
        '    methods:',
        '      retrieve: get /accounts/{id}',
        '      legacy: get /legacy/{id}',
        '',
      ].join('\n'),
    );

    expect(listFindings(diagnostics, ['Model/DuplicateDefinition'])).toEqual([
      [
        'Model/DuplicateDefinition',
        DiagnosticSeverity.warning,
        'The model LegacyAccount has the same schema as Account, which names every use of it.',
      ],
    ]);
    expect(findMethod(model, 'legacy')?.responseType).toEqual(accountReference);
  });

  it("an alias's deduplicate is Config/NotYetHonoured and is not read", async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      [
        'organization: { name: acme }',
        'environments: { production: https://api.acme.example }',
        'resources:',
        '  accounts:',
        '    models:',
        '      account: Account',
        '      profile: { type: alias, to: accounts.account, deduplicate: [LegacyAccount] }',
        '    methods:',
        '      legacy: get /legacy/{id}',
        '',
      ].join('\n'),
    );

    expect(listFindings(diagnostics, ['Config/NotYetHonoured'])).toEqual([
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'The model accounts.profile lists LegacyAccount in deduplicate, which an alias does not take yet, so it is left out.',
      ],
    ]);
    expect(diagnostics.find(({ code }) => code === 'Config/NotYetHonoured')?.detail).toBe(
      'Owner: F7.',
    );
    expect(findMethod(model, 'legacy')?.responseType).toMatchObject({
      kind: TypeReferenceKind.object,
    });
  });

  it('force_params_generation sets isParamsForced', async () => {
    const { model } = await buildWithAccountModel(
      '{ openapi_uri: Account, force_params_generation: true }',
    );

    expect(model.models.map(({ name, isParamsForced }) => [name, isParamsForced])).toEqual([
      ['Account', true],
    ]);
  });

  it('honours deduplicate and force_params_generation under x-stainless-model', async () => {
    const extendedSpec = specYaml.replace(
      '    Account:\n',
      '    Account:\n      x-stainless-model: { path: accounts.account, deduplicate: [LegacyAccount], force_params_generation: true }\n',
    );
    const { model, diagnostics } = await buildInlineSdkModel(
      extendedSpec,
      [
        'organization: { name: acme }',
        'environments: { production: https://api.acme.example }',
        'resources:',
        '  accounts:',
        '    methods:',
        '      retrieve: get /accounts/{id}',
        '      legacy: get /legacy/{id}',
        '',
      ].join('\n'),
    );

    expect(findMethod(model, 'legacy')?.responseType).toEqual(accountReference);
    expect(model.models.map(({ name, isParamsForced }) => [name, isParamsForced])).toEqual([
      ['Account', true],
    ]);
    expect(listFindings(diagnostics, ['Config/NotYetHonoured'])).toEqual([]);
  });

  it('sets isStandaloneApi from the declaring resource for a config entry and for x-stainless-model alike (475 review M-4)', async () => {
    const extendedSpec = specYaml.replace(
      '    LegacyAccount:\n',
      '    LegacyAccount:\n      x-stainless-model: accounts.cards.legacy_account\n',
    );
    const { model } = await buildInlineSdkModel(
      extendedSpec,
      [
        'organization: { name: acme }',
        'environments: { production: https://api.acme.example }',
        'resources:',
        '  accounts:',
        '    models: { account: "#/components/schemas/Account" }',
        '    methods:',
        '      retrieve: get /accounts/{id}',
        '    subresources:',
        '      cards:',
        '        standalone_api: true',
        '        methods:',
        '          legacy: get /legacy/{id}',
        '',
      ].join('\n'),
    );

    expect(model.models.map(({ name, isStandaloneApi }) => [name, isStandaloneApi])).toEqual([
      ['Account', false],
      ['LegacyAccount', true],
    ]);
  });

  it("an alias model's specPointer is null and its findings carry the config key", async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      [
        'organization: { name: acme }',
        'environments: { production: https://api.acme.example }',
        'resources:',
        '  accounts:',
        '    models:',
        '      account: Account',
        '      profile: { type: alias, to: accounts.account }',
        '      ghost: { type: alias, to: accounts.nowhere }',
        '    methods:',
        '      retrieve: get /accounts/{id}',
        '',
      ].join('\n'),
    );

    expect(model.models.map(({ name, specPointer }) => [name, specPointer])).toEqual([
      ['Account', '/components/schemas/Account'],
      ['Profile', null],
    ]);
    expect(
      diagnostics
        .filter(({ code }) => code === 'Model/NotFound')
        .map(({ location }) => [location.spec, location.config?.keyPath]),
    ).toEqual([[null, 'resources.accounts.models.ghost']]);
  });
});
