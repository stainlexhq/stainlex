import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-param-variants-'));

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

/**
 * A spec whose models are used in requests, responses or both (TS-2; M2-Q40 as changed by OD-6):
 * `EveryoneRule` and `GroupRule` on both sides, with `readOnly` and `writeOnly` fields, nested
 * inline objects two deep, an inline array item and a `param_model` field; an alias of
 * `EveryoneRule` and one of the `param_model` model `Tag`; `Label` and `Team` in requests only;
 * `Badge` in a response only.
 */
const specYaml = [
  'openapi: 3.1.0',
  'info: { title: Param Variants API, version: 1.0.0 }',
  'paths:',
  '  /policies:',
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [rule]',
  '              properties:',
  "                rule: { $ref: '#/components/schemas/EveryoneRule' }",
  '      responses:',
  "        '200':",
  '          description: The rule.',
  '          content:',
  '            application/json:',
  "              schema: { $ref: '#/components/schemas/EveryoneRule' }",
  '  /policy-drafts:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              allOf:',
  "                - { $ref: '#/components/schemas/EveryoneRule' }",
  '                - { type: object, properties: { note: { type: string } } }',
  "      responses: { '204': { description: ok } }",
  '  /labels:',
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              properties:',
  "                label: { $ref: '#/components/schemas/Label' }",
  "      responses: { '204': { description: ok } }",
  '  /teams:',
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              properties:',
  "                team: { $ref: '#/components/schemas/Team' }",
  "      responses: { '204': { description: ok } }",
  '  /badges:',
  '    get:',
  '      responses:',
  "        '200':",
  '          description: The badge.',
  '          content:',
  '            application/json:',
  "              schema: { $ref: '#/components/schemas/Badge' }",
  'components:',
  '  schemas:',
  '    EveryoneRule:',
  '      description: Matches everyone.',
  '      type: object',
  '      required: [id, group, secret]',
  '      properties:',
  '        id: { type: string, readOnly: true }',
  "        group: { $ref: '#/components/schemas/GroupRule' }",
  '        secret: { type: string, writeOnly: true }',
  '        meta:',
  '          type: object',
  '          required: [token, etag]',
  '          properties:',
  '            token: { type: string, writeOnly: true }',
  '            etag: { type: string, readOnly: true }',
  '            inner:',
  '              type: object',
  '              properties:',
  '                depth: { type: string, readOnly: true }',
  '                hint: { type: string }',
  '        items:',
  '          type: array',
  '          items: { type: object, required: [label], properties: { label: { type: string } } }',
  "        tag: { $ref: '#/components/schemas/Tag' }",
  '    Tag:',
  '      type: object',
  '      required: [label]',
  '      properties:',
  '        label: { type: string }',
  '    TagInput:',
  '      type: object',
  '      required: [label, color]',
  '      properties:',
  '        label: { type: string }',
  '        color: { type: string }',
  '    GroupRule:',
  '      type: object',
  '      required: [id, name, pin]',
  '      properties:',
  '        id: { type: string, readOnly: true }',
  '        name: { type: string }',
  '        pin: { type: string, writeOnly: true }',
  '    Team:',
  '      type: object',
  '      required: [group]',
  '      properties:',
  "        group: { $ref: '#/components/schemas/GroupRule' }",
  '    Label:',
  '      type: object',
  '      required: [id, text]',
  '      properties:',
  '        id: { type: string, readOnly: true }',
  '        text: { type: string }',
  '        secret: { type: string, writeOnly: true }',
  '    Badge:',
  '      type: object',
  '      required: [id, title]',
  '      properties:',
  '        id: { type: string, readOnly: true }',
  '        title: { type: string }',
  '        pin: { type: string, writeOnly: true }',
].join('\n');

/** The config binding every method of the spec. */
const configLines = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  policies:',
  '    models:',
  '      everyone_rule: EveryoneRule',
  '      group_rule: GroupRule',
  "      tag: { openapi_uri: '#/components/schemas/Tag', param_model: policies.tag_input }",
  '      tag_input: TagInput',
  '      everyone_rule_alias: { type: alias, to: policies.everyone_rule }',
  '      tag_alias: { type: alias, to: policies.tag }',
  '    methods:',
  '      create: post /policies',
  '      create_draft: post /policy-drafts',
  '  teams:',
  '    models: { team: Team }',
  '    methods:',
  '      create: post /teams',
  '  labels:',
  '    models: { label: Label }',
  '    methods:',
  '      create: post /labels',
  '  badges:',
  '    models: { badge: Badge }',
  '    methods:',
  '      retrieve: get /badges',
  '',
].join('\n');

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** Builds a spec's SDK model through the real pipeline: the param variants spec and config by default. */
async function buildModel(specText = specYaml, configText = configLines): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specText);
  writeFileSync(configPath, configText);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the param variants spec did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
}

/** Builds a spec's SDK model and writes the SDK, which must have no unwritable shape. */
async function writeSdk(
  specText = specYaml,
  configText = configLines,
): Promise<readonly IOutputFile[]> {
  const model = await buildModel(specText, configText);
  expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
  return typeScriptWriter.write(model, context);
}

/**
 * Adds lines to the param variants spec or config, each block after the line that ends with its
 * anchor.
 */
function insertAfter(text: string, anchor: string, lines: readonly string[]): string {
  const at = text.indexOf(anchor);
  if (at === -1) {
    throw new Error(`${anchor} is not in the text`);
  }
  const end = at + anchor.length;
  return `${text.slice(0, end)}\n${lines.join('\n')}${text.slice(end)}`;
}

/** Finds one output file's content by path. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(
      `${path} was not written: ${files.map(({ path: written }) => written).join(', ')}`,
    );
  }
  return file.content;
}

/** The client class the generated SDK exports by default, named for the organization. */
const clientClassName = 'Acme';

/**
 * Cuts one top-level declaration out of a file: from the line that starts it to the first closing
 * brace at the start of a line.
 */
function declarationOf(content: string, start: string): string {
  const from = content.indexOf(`\n${start}`) + 1;
  if (from === 0) {
    throw new Error(`${start} was not written`);
  }
  return content.slice(from, content.indexOf('\n}', from) + '\n}'.length);
}

describe('a declared model used in requests and responses (TS-2; M2-Q40 changed by OD-6)', () => {
  it('a model in body and response writes EveryoneRule and EveryoneRuleParam', async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');

    expect(policies).toContain(
      [
        '/**',
        ' * Matches everyone.',
        ' */',
        'export interface EveryoneRule {',
        '  id: string;',
        '',
        '  group: GroupRule;',
        '',
        '  items?: Array<EveryoneRule.Item>;',
        '',
        '  meta?: EveryoneRule.Meta;',
        '',
        '  tag?: Tag;',
        '}',
      ].join('\n'),
    );
    expect(policies).toContain(
      [
        '/**',
        ' * Matches everyone.',
        ' */',
        'export interface EveryoneRuleParam {',
        '  group: GroupRuleParam;',
        '',
        '  secret: string;',
        '',
        '  items?: Array<EveryoneRuleParam.Item>;',
        '',
        '  meta?: EveryoneRuleParam.Meta;',
        '',
        '  tag?: Tag;',
        '}',
      ].join('\n'),
    );
    expect(policies).toContain(
      'export interface PolicyCreateParams {\n  rule: EveryoneRuleParam;\n}',
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a request-only model that holds no both-sided model is unchanged byte for byte', async () => {
    const files = await writeSdk();

    expect(contentOf(files, 'src/resources/labels.ts')).toBe(
      [
        '// File generated from our OpenAPI spec by stainlex 0.0.0-test.',
        '',
        "import { APIResource } from '../core/resource';",
        "import { APIPromise } from '../core/api-promise';",
        "import { buildHeaders } from '../internal/headers';",
        "import { RequestOptions } from '../internal/request-options';",
        '',
        'export class Labels extends APIResource {',
        '  create(body: LabelCreateParams | null | undefined = {}, options?: RequestOptions): APIPromise<void> {',
        "    return this._client.post('/labels', {",
        '      body,',
        '      ...options,',
        "      headers: buildHeaders([{ Accept: '*/*' }, options?.headers]),",
        '    });',
        '  }',
        '}',
        '',
        'export interface Label {',
        '  id?: string;',
        '',
        '  text: string;',
        '',
        '  secret?: string;',
        '}',
        '',
        'export interface LabelCreateParams {',
        '  label?: Label;',
        '}',
        '',
        'export declare namespace Labels {',
        '  export { type Label as Label, type LabelCreateParams as LabelCreateParams };',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('XParam refers to YParam for a nested both-sided model', async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');

    expect(policies).toContain(
      [
        'export interface GroupRule {',
        '  id: string;',
        '',
        '  name: string;',
        '}',
        '',
        'export interface GroupRuleParam {',
        '  name: string;',
        '',
        '  pin: string;',
        '}',
      ].join('\n'),
    );
    expect(policies).toContain('  group: GroupRuleParam;');
  });

  it('readOnly id is absent from XParam and required in X', async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');
    const param = policies.slice(
      policies.indexOf('export interface EveryoneRuleParam {'),
      policies.indexOf('export interface GroupRule {'),
    );

    expect(param).not.toContain(' id');
    expect(policies).toContain('export interface EveryoneRule {\n  id: string;');
  });

  it('a response-only model is unchanged byte for byte', async () => {
    const files = await writeSdk();

    expect(contentOf(files, 'src/resources/badges.ts')).toBe(
      [
        '// File generated from our OpenAPI spec by stainlex 0.0.0-test.',
        '',
        "import { APIResource } from '../core/resource';",
        "import { APIPromise } from '../core/api-promise';",
        "import { RequestOptions } from '../internal/request-options';",
        '',
        'export class Badges extends APIResource {',
        '  retrieve(options?: RequestOptions): APIPromise<Badge> {',
        "    return this._client.get('/badges', options);",
        '  }',
        '}',
        '',
        'export interface Badge {',
        '  id?: string;',
        '',
        '  title: string;',
        '',
        '  pin?: string;',
        '}',
        '',
        'export declare namespace Badges {',
        '  export { type Badge as Badge };',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('a body composing a both-sided model extends its Param form and stays required', async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');

    expect(policies).toContain(
      'export interface PolicyCreateDraftParams extends EveryoneRuleParam {\n  note?: string;\n}',
    );
    expect(policies).toContain('createDraft(body: PolicyCreateDraftParams, options?');
  });

  it('generated tests send the Param form: no readOnly field at any depth', async () => {
    const files = await writeSdk();

    expect(contentOf(files, 'tests/api-resources/policies.test.ts')).toContain(
      "rule: { group: { name: 'name', pin: 'pin' }, secret: 'secret' }",
    );
  });

  it('XParam names a param_model model as itself, not as its params model, as a request-only model does (review M-1)', async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');
    const param = policies.slice(
      policies.indexOf('export interface EveryoneRuleParam {'),
      policies.indexOf('export interface GroupRule {'),
    );

    expect(param).toContain('  tag?: Tag;');
    expect(param).not.toContain('TagInput');
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it("XParam's inline item is XParam.Item: XParam declares its own nested namespace (OD-64)", async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');
    const param = declarationOf(policies, 'export interface EveryoneRuleParam {');

    expect(policies).toContain('export namespace EveryoneRuleParam {');
    expect(param).toContain('  meta?: EveryoneRuleParam.Meta;');
    expect(param).toContain('  items?: Array<EveryoneRuleParam.Item>;');
    expect(param).not.toContain('EveryoneRule.');
  });

  it("X's nested namespace drops writeOnly fields and XParam's drops readOnly ones, at every depth (OD-6, 109 review M-2)", async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');

    expect(declarationOf(policies, 'export namespace EveryoneRule {')).toBe(
      [
        'export namespace EveryoneRule {',
        '  export interface Item {',
        '    label: string;',
        '  }',
        '',
        '  export interface Meta {',
        '    etag: string;',
        '',
        '    inner?: EveryoneRule.Meta.Inner;',
        '  }',
        '',
        '  export namespace Meta {',
        '    export interface Inner {',
        '      depth?: string;',
        '',
        '      hint?: string;',
        '    }',
        '  }',
        '}',
      ].join('\n'),
    );
    expect(declarationOf(policies, 'export namespace EveryoneRuleParam {')).toBe(
      [
        'export namespace EveryoneRuleParam {',
        '  export interface Item {',
        '    label: string;',
        '  }',
        '',
        '  export interface Meta {',
        '    token: string;',
        '',
        '    inner?: EveryoneRuleParam.Meta.Inner;',
        '  }',
        '',
        '  export namespace Meta {',
        '    export interface Inner {',
        '      hint?: string;',
        '    }',
        '  }',
        '}',
      ].join('\n'),
    );
  });

  it('an alias of a both-sided model writes its Param form, aliasing the Param form (OD-64)', async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');

    expect(policies).toContain('export type EveryoneRuleAlias = EveryoneRule;');
    expect(policies).toContain('export type EveryoneRuleAliasParam = EveryoneRuleParam;');
  });

  it('an alias of a model with a param_model writes no Param form, as its target has none', async () => {
    const files = await writeSdk();
    const policies = contentOf(files, 'src/resources/policies.ts');

    expect(policies).toContain('export type TagAlias = Tag;');
    expect(policies).not.toContain('TagAliasParam');
  });

  it('the resource index and the client namespace re-export each XParam beside its X (OD-64)', async () => {
    const files = await writeSdk();
    const index = contentOf(files, 'src/resources/index.ts');

    expect(index).toContain('type EveryoneRule,\n  type EveryoneRuleParam,');
    expect(index).toContain('type GroupRule,\n  type GroupRuleParam,');
    expect(index).toContain('type EveryoneRuleAlias,\n  type EveryoneRuleAliasParam,');
    expect(contentOf(files, 'src/client.ts')).toContain(
      '  export type EveryoneRuleParam = API.EveryoneRuleParam;',
    );
  });

  it('a caller types the Param forms from the resources entry: writeOnly fields at every depth, and X reads readOnly ones', async () => {
    const files = await writeSdk();
    const usage = [
      `import ${clientClassName} from '${packageName}';`,
      `import type { EveryoneRule, EveryoneRuleAliasParam, EveryoneRuleParam } from '${packageName}/resources';`,
      '',
      `declare const client: ${clientClassName};`,
      '',
      'export const rule: EveryoneRuleParam = {',
      "  group: { name: 'name', pin: 'pin' },",
      "  secret: 'secret',",
      "  meta: { token: 'token', inner: { hint: 'hint' } },",
      "  items: [{ label: 'label' }],",
      '};',
      'export const aliased: EveryoneRuleAliasParam = rule;',
      'export const created = client.policies.create({ rule: aliased });',
      '',
      'export function readEtag(returned: EveryoneRule): string | undefined {',
      '  return returned.meta?.etag ?? returned.meta?.inner?.depth;',
      '}',
      '',
    ].join('\n');

    expect(
      compileStrictly(
        [...files, { path: 'tests/param-variant-usage.test.ts', content: usage }],
        temporaryDirectory,
        packageName,
      ),
    ).toEqual({ status: 0, output: '' });
  });

  it("refuses a nested type of XParam's namespace named like a Param form a nested type uses, which would hide it (P1, 110 review I1)", async () => {
    const withGroup = insertAfter(specYaml, '            etag: { type: string, readOnly: true }', [
      "            group: { $ref: '#/components/schemas/GroupRule' }",
    ]);
    const spec = insertAfter(withGroup, "        tag: { $ref: '#/components/schemas/Tag' }", [
      '        group_rule_param: { type: object, properties: { note: { type: string } } }',
    ]);

    expect(typeScriptWriter.findUnwritableShapes(await buildModel(spec))).toEqual([
      expect.objectContaining({
        kind: UnwritableShapeKind.hiddenModel,
        description:
          'nested type EveryoneRuleParam.GroupRuleParam: inside namespace EveryoneRuleParam it would hide the model GroupRuleParam, which a nested type uses; rename the property or the model',
      }),
    ]);
  });

  it('X imports the model of a writeOnly field it leaves out, unused and harmless, and the SDK compiles (110 review, concern 4)', async () => {
    const withOwnerField = insertAfter(
      specYaml,
      "        tag: { $ref: '#/components/schemas/Tag' }",
      ["        owner: { $ref: '#/components/schemas/Owner', writeOnly: true }"],
    );
    const spec = insertAfter(withOwnerField, '  schemas:', [
      '    Owner:',
      '      type: object',
      '      required: [name]',
      '      properties:',
      '        name: { type: string }',
    ]);
    const config = insertAfter(configLines, '      retrieve: get /badges', [
      '  owners:',
      '    models: { owner: Owner }',
    ]);
    const files = await writeSdk(spec, config);
    const policies = contentOf(files, 'src/resources/policies.ts');

    expect(policies).toContain("import type { Owner, OwnerParam } from './owners';");
    expect(declarationOf(policies, 'export interface EveryoneRule {')).not.toContain('owner');
    expect(declarationOf(policies, 'export interface EveryoneRuleParam {')).toContain(
      '  owner?: OwnerParam;',
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a request-only model holding a both-sided model names its Param form, imports it, and its generated test compiles (OD-58)', async () => {
    const files = await writeSdk();
    const teams = contentOf(files, 'src/resources/teams.ts');

    expect(teams).toContain('export interface Team {\n  group: GroupRuleParam;\n}');
    expect(teams).toContain("import type { GroupRuleParam } from './policies';");
    expect(contentOf(files, 'tests/api-resources/teams.test.ts')).toContain(
      "team: { group: { name: 'name', pin: 'pin' } }",
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });
});
