import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import {
  TargetConfigurationException,
  type IOutputFile,
  isScriptOutput,
  surfacePositionsFilePath,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildClientCoreModel, buildFixtureModel } from '../../test/fixture-model.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/** A spec with fields, options and descriptions of very different lengths, to test alignment. */
const alignmentSpec = `openapi: 3.0.3
info: { title: Alignment API, version: 1.0.0 }
paths:
  /widgets/{widget_identifier}:
    post:
      operationId: updateWidget
      parameters:
        - { name: widget_identifier, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [n]
              properties:
                n: { type: integer }
                a_much_longer_optional_field_name: { type: string, description: Optional and long. }
                flag: { type: boolean }
      responses:
        '200':
          description: The widget.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Widget' }
    delete:
      operationId: deleteWidget
      parameters:
        - { name: widget_identifier, in: path, required: true, schema: { type: string } }
      responses:
        '204': { description: Deleted. }
components:
  schemas:
    Widget:
      type: object
      required: [id, size_in_bytes]
      properties:
        id: { type: string }
        size_in_bytes: { type: integer, description: The size, a field whose description is long enough to wrap past eighty characters of text. }
        ratio: { type: number, nullable: true }
        tags: { type: array, items: { type: string } }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The alignment spec's config: two options of very different name lengths. */
const alignmentConfig = `organization: { name: widgetco }
environments:
  production: https://api.widgets.invalid
client_settings:
  opts:
    a: { type: string, read_env: WIDGETCO_A, auth: { security_scheme: BearerAuth } }
    an_option_with_a_rather_long_name: { type: string }
resources:
  widgets:
    models: { widget: Widget }
    methods:
      update: post /widgets/{widget_identifier}
      delete: delete /widgets/{widget_identifier}
targets:
  go: { package_name: widgetco, options: { go_module_path_override: example.invalid/widgetco-go, enable_v2: true } }
`;

/**
 * Builds the model of an inline spec and config.
 *
 * @param root - a scratch directory.
 * @param specYaml - the spec.
 * @param configYaml - the config.
 * @returns the model.
 */
async function buildInlineModel(
  root: string,
  specYaml: string,
  configYaml: string,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(root, 'fixture-'));
  writeFileSync(join(directory, 'openapi.yml'), specYaml);
  writeFileSync(join(directory, 'stainless.yml'), configYaml);
  return buildFixtureModel(directory, ['go']);
}

/**
 * Writes files under a directory.
 *
 * @param directory - the SDK's root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('GoWriter on client-core (M4 task 326)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-writer-'));
    model = await buildClientCoreModel(repositoryRoot, GoSurface.v2);
    files = await goWriter.write(model, context);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('refuses the option defaults and the server variable no pin shows, and warns of each other client behaviour it leaves out (task 463)', () => {
    const { shapes, warnings } = goWriter.inspect(model);

    expect(
      shapes.map(({ description, configKeyPath, owner }) => ({
        description,
        configKeyPath,
        owner,
      })),
    ).toEqual(
      [
        [
          'client option acme_version: a default value',
          'client_settings.opts.acme_version.default',
        ],
        ['client option region: a default value', 'client_settings.opts.region.default'],
        ['client option region: a server variable', 'client_settings.opts.region.server_variable'],
      ].map(([description, configKeyPath]) => ({
        description: `${description ?? ''}, which no pinned Stainless Go SDK shows`,
        configKeyPath,
        owner: 'phase 4, re-check on new evidence',
      })),
    );
    expect(
      warnings
        .filter(({ code }) => code === 'Unsupported/BehaviourNotWritten')
        .map(({ code, description }) => ({ code, description })),
    ).toEqual(
      [
        'client: option acme_version sent in the header',
        'client: environment regional server variable',
      ].map((behaviour) => ({
        code: 'Unsupported/BehaviourNotWritten',
        description: `${behaviour} is not written yet`,
      })),
    );
  });

  it('refuses omit_stainless_headers, which no pin shows (client-quiet-static, task 463)', async () => {
    const source = join(repositoryRoot, 'packages/conformance/fixtures/client-quiet-static');
    const directory = mkdtempSync(join(root, 'client-quiet-static-'));
    writeFileSync(join(directory, 'openapi.yml'), readFileSync(join(source, 'openapi.yml')));
    writeFileSync(
      join(directory, 'stainless.yml'),
      readFileSync(join(source, 'stainless.yml'), 'utf8').replace(
        /typescript: \{[^}]*\}/u,
        'go: { package_name: acme, options: { go_module_path_override: conformance.invalid/acme-go } }',
      ),
    );

    const { shapes } = goWriter.inspect(await buildFixtureModel(directory, ['go']));

    expect(
      shapes.map(({ description, configKeyPath }) => ({ description, configKeyPath })),
    ).toEqual([
      {
        description: 'omitted Stainless headers, which no pinned Stainless Go SDK shows',
        configKeyPath: 'client_settings.omit_stainless_headers',
      },
    ]);
  });

  it('writes the same bytes twice (P3)', async () => {
    expect(await goWriter.write(model, context)).toEqual(files);
  });

  it('lets a build go over the mock log and no user file (R90)', () => {
    const patterns = goWriter.listScriptOutputs();

    expect(
      ['.stdy.log', 'lib/.stdy.log', 'go.work', 'lib/custom.go'].filter((path) =>
        isScriptOutput({ path, isDirectory: false, isLink: false }, patterns),
      ),
    ).toEqual(['.stdy.log']);
  });

  it('writes the surface-positions sidecar from the SDK model (task 1360)', () => {
    const sidecar = files.find(({ path }) => path === surfacePositionsFilePath);

    expect(JSON.parse(sidecar?.content ?? '{}')).toEqual({
      Card: 'response',
      CardNewParams: 'request',
    });
  });

  it('writes the generated files it owns as snapshotted', () => {
    const generated = files.filter(({ path }) =>
      ['go.mod', 'aliases.go', 'card.go', 'client.go', 'internal/version.go'].includes(path),
    );
    for (const file of generated) {
      expect(file.content).toMatchSnapshot(file.path);
    }
  });

  it('ships the encoding/json fork with its Go Authors headers and Go licence beside it', () => {
    const fork = files.filter(({ path }) => path.startsWith('internal/encoding/json/'));
    const licence = fork.find(({ path }) => path === 'internal/encoding/json/LICENSE');

    expect(licence?.content).toMatch(/^Copyright 2009 The Go Authors\./);
    // `opt.go` and `time.go` are the reference SDK's own additions to the fork, fenced `EDIT(begin)`,
    // with no Go Authors header (H:internal/encoding/json/opt.go@8dd4897, time.go@8dd4897).
    const goAuthorsFiles = fork.filter(
      ({ path }) => /json\/[a-z]+\.go$/.test(path) && !/\/(opt|time)\.go$/.test(path),
    );

    expect(goAuthorsFiles.length).toBe(8);
    expect(
      goAuthorsFiles.every(({ content }) =>
        content.includes('The Go Authors. All rights reserved.'),
      ),
    ).toBe(true);
  });

  it(
    'writes gofmt-canonical source that builds and vets offline',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const directory = join(root, 'client-core');
      writeTree(directory, files);

      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    },
  );

  it(
    'aligns fields and options of very different name lengths as gofmt does',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const alignmentModel = await buildInlineModel(root, alignmentSpec, alignmentConfig);
      const alignmentFiles = await goWriter.write(alignmentModel, context);
      const directory = join(root, 'alignment');
      writeTree(directory, alignmentFiles);

      expect(goWriter.inspect(alignmentModel).shapes).toEqual([]);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    },
  );

  it('refuses what the skeleton does not write, naming each shape', async () => {
    const refusedConfig = alignmentConfig
      .replace(
        'go: { package_name: widgetco, options: { go_module_path_override: example.invalid/widgetco-go, enable_v2: true } }',
        'go: { package_name: widgetco }',
      )
      .replace(
        '      delete: delete /widgets/{widget_identifier}\n',
        '      delete: delete /widgets/{widget_identifier}\n    subresources:\n      parts:\n        standalone_api: true\n        methods:\n          remove: delete /widgets/{widget_identifier}\n',
      );
    const refusedModel = await buildInlineModel(root, alignmentSpec, refusedConfig);
    const { shapes } = goWriter.inspect(refusedModel);

    expect(shapes.map(({ kind, description }) => ({ kind, description }))).toEqual(
      [
        'a module path: set module_path, go_module_path_override or production_repo',
        'resource widgets.parts: a standalone API sub-resource',
      ].map((description) => ({ kind: UnwritableShapeKind.notYetWritten, description })),
    );
  });

  it('f23-acceptance-5: inspect raises Go/ModulePathConflict when module_path and the override differ', async () => {
    const conflictingConfig = alignmentConfig.replace(
      'go: { package_name: widgetco, options:',
      'go: { package_name: widgetco, module_path: example.invalid/other, options:',
    );
    const conflictingModel = await buildInlineModel(root, alignmentSpec, conflictingConfig);

    expect(() => goWriter.inspect(conflictingModel)).toThrow(TargetConfigurationException);
  });

  it('writes the v1 surface, which no option selecting v2 leaves selected, and refuses code_style v2_migration (M5b tasks 444 and 455)', async () => {
    const withOptions = (options: string): string =>
      alignmentConfig.replace('enable_v2: true', options);
    const v1Model = await buildInlineModel(root, alignmentSpec, withOptions('enable_v2: false'));
    const migrationModel = await buildInlineModel(
      root,
      alignmentSpec,
      withOptions('enable_v2: true, code_style: v2_migration'),
    );

    expect(goWriter.inspect(v1Model).shapes).toEqual([]);
    expect(goWriter.inspect(migrationModel).shapes.map(({ description }) => description)).toEqual([
      'code_style v2_migration',
    ]);
  });

  it('inspect raises Go/ConflictingSurfaceOptions for enable_v2: true with code_style: v1 (M5b task 444)', async () => {
    const conflictingConfig = alignmentConfig.replace(
      'enable_v2: true',
      'enable_v2: true, code_style: v1',
    );
    const conflictingModel = await buildInlineModel(root, alignmentSpec, conflictingConfig);

    expect(() => goWriter.inspect(conflictingModel)).toThrow(TargetConfigurationException);
    expect(() => goWriter.inspect(conflictingModel)).toThrow(/code_style.*enable_v2/);
  });

  it('refuses an array of nullable items, so goNullableMapItems changes no written output (M5b task 444)', async () => {
    const nullableConfig = alignmentConfig.replace(
      'go: { package_name: widgetco,',
      'go: { package_name: widgetco, edition: go.2026-04-15,',
    );
    const nullableSpec = alignmentSpec.replace(
      'tags: { type: array, items: { type: string } }',
      'tags: { type: array, items: { type: string, nullable: true } }',
    );
    const nullableModel = await buildInlineModel(root, nullableSpec, nullableConfig);

    expect(nullableModel.goTarget?.nullableMapItems).toBe(true);
    expect(goWriter.inspect(nullableModel).shapes.map(({ description }) => description)).toEqual([
      'model Widget: property tags',
    ]);
  });

  it('derives the module path from the production repository and writes go 1.22 by default', async () => {
    const derivedConfig = alignmentConfig.replace(
      'go: { package_name: widgetco, options: { go_module_path_override: example.invalid/widgetco-go, enable_v2: true } }',
      'go: { package_name: widgetco, production_repo: acme/widgetco-go, options: { enable_v2: true } }',
    );
    const derivedModel = await buildInlineModel(root, alignmentSpec, derivedConfig);
    const goMod = (await goWriter.write(derivedModel, context)).find(
      ({ path }) => path === 'go.mod',
    );

    expect(goWriter.inspect(derivedModel).shapes).toEqual([]);
    expect(goMod?.content.startsWith('module github.com/acme/widgetco-go\n\ngo 1.22\n')).toBe(true);
  });

  it('files a bare production_repo under organization.github_org in the module path (task 1374, F37)', async () => {
    // knock-go `go.mod:1@4b86a0d` is `module github.com/knocklabs/knock-go` under `github_org: knocklabs`
    // and `production_repo: knocklabs/knock-go`; the bare form is UNCONFIRMED (no pin shows it).
    const githubOrgConfig = alignmentConfig
      .replace(
        'organization: { name: widgetco }',
        'organization: { name: knock, github_org: knocklabs }',
      )
      .replace(
        'go: { package_name: widgetco, options: { go_module_path_override: example.invalid/widgetco-go, enable_v2: true } }',
        'go: { package_name: widgetco, production_repo: knock-go, options: { enable_v2: true } }',
      );
    const githubOrgModel = await buildInlineModel(root, alignmentSpec, githubOrgConfig);
    const goMod = (await goWriter.write(githubOrgModel, context)).find(
      ({ path }) => path === 'go.mod',
    );

    expect(goWriter.inspect(githubOrgModel).shapes).toEqual([]);
    expect(goMod?.content.startsWith('module github.com/knocklabs/knock-go\n')).toBe(true);
  });

  it('refuses a package name that is no Go identifier, and an option whose name the runtime takes', async () => {
    const refusedConfig = alignmentConfig
      .replace('go: { package_name: widgetco,', 'go: { package_name: widget-co,')
      .replace(
        '    an_option_with_a_rather_long_name: { type: string }',
        '    execute: { type: string }',
      );
    const refusedModel = await buildInlineModel(root, alignmentSpec, refusedConfig);

    expect(goWriter.inspect(refusedModel).shapes.map(({ configKeyPath }) => configKeyPath)).toEqual(
      ['targets.go.package_name', 'client_settings.opts.execute'],
    );
  });
});
