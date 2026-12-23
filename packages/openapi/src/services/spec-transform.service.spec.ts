import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import type { ISpecDocument } from '../interfaces/i-spec-document.js';
import { createOpenapiModule } from '../openapi.module.js';
import { NodeRemoteDocumentFetcher } from './node.remote-document-fetcher.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const { specLoaderService } = createOpenapiModule(
  yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-spec-transform-'));
const specPath = fileURLToPath(
  new URL('../../../../test/fixtures/openapi/transforms.yaml', import.meta.url),
);

interface ITransformRun {
  spec: ISpecDocument;
  diagnostics: readonly IDiagnostic[];
}

interface IInvalidRun {
  spec: ISpecDocument | null;
  diagnostics: readonly IDiagnostic[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Loads the transforms fixture with a config whose `openapi` section is the given YAML.
 *
 * @param openapiLines - the lines under `openapi:`, already indented by two spaces.
 * @param path - the spec to load; the transforms fixture by default.
 * @returns the loaded spec and every diagnostic the config and the load raised.
 */
async function loadWithTransforms(openapiLines: string, path = specPath): Promise<ITransformRun> {
  const { spec, diagnostics } = await loadAllowingInvalid(openapiLines, path);
  if (spec === null) {
    throw new Error(`the spec did not load: ${JSON.stringify(diagnostics)}`);
  }
  return { spec, diagnostics };
}

/**
 * Loads like {@link loadWithTransforms}, but returns a spec that is not valid OpenAPI as `null`.
 *
 * @param openapiLines - the lines under `openapi:`, already indented by two spaces.
 * @param path - the spec to load.
 * @returns the loaded spec, or `null`, and every diagnostic.
 */
async function loadAllowingInvalid(openapiLines: string, path = specPath): Promise<IInvalidRun> {
  const configPath = join(temporaryDirectory, 'stainless.yml');
  writeFileSync(configPath, `organization: { name: acme }\nopenapi:\n${openapiLines}`);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await specLoaderService.load(
    {
      specPaths: [path],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: config?.openapi?.transforms ?? [],
      configPositions: configDocument.positions,
    },
    collector,
  );
  return { spec, diagnostics: collector.list() };
}

/**
 * @param diagnostics - a run's findings.
 * @param code - the code to keep.
 * @returns the findings with that code.
 */
function withCode(diagnostics: readonly IDiagnostic[], code: string): readonly IDiagnostic[] {
  return diagnostics.filter((diagnostic) => diagnostic.code === code);
}

describe('SpecTransformService', () => {
  it('an entry with only target and keys is Transform/MissingCommand suggesting remove', async () => {
    const { spec, diagnostics } = await loadWithTransforms(
      [
        '  transforms:',
        '    - reason: drop the limit',
        '      args: { target: "$.paths./accounts.get.parameters[1]", keys: [schema] }',
        '    - command: remove',
        '      args: { target: "$.components.schemas.Account.properties.internal" }',
      ].join('\n'),
    );
    const [missing] = withCode(diagnostics, 'Transform/MissingCommand');

    expect(missing?.severity).toBe(DiagnosticSeverity.error);
    expect(missing?.location.config).toEqual(
      expect.objectContaining({ line: 4, keyPath: 'openapi.transforms[0]' }),
    );
    expect(missing?.fix).toContain('remove');
    expect(spec.document.paths?.['/accounts']?.get?.parameters?.[1]).toEqual(
      expect.objectContaining({ schema: { type: 'integer' } }),
    );
    expect(spec.document.components?.schemas?.Account?.properties).not.toHaveProperty('internal');
  });

  it('an entry without command whose args fit several commands suggests none', async () => {
    const { diagnostics } = await loadWithTransforms(
      ['  transforms:', '    - args: { target: "$.info.title", value: Renamed }'].join('\n'),
    );

    expect(withCode(diagnostics, 'Transform/MissingCommand')[0]?.fix).toBeNull();
  });

  it('a command outside the six is Config/NotYetHonoured at its command and skipped', async () => {
    const { spec, diagnostics } = await loadWithTransforms(
      [
        '  transforms:',
        '    - command: extractToRefs',
        '      reason: For better names',
        '      args: { ref: { target: "$.components.schemas.Account", name: Other } }',
        '    - command: update',
        '      args: { target: "$.info.title", value: Renamed }',
      ].join('\n'),
    );
    const [notHonoured] = withCode(diagnostics, 'Config/NotYetHonoured');

    expect(notHonoured?.severity).toBe(DiagnosticSeverity.error);
    expect(notHonoured?.message).toContain('extractToRefs');
    expect(notHonoured?.message).not.toContain('F5');
    expect(notHonoured?.detail).toBe('Owner: F5, phase 1.');
    expect(notHonoured?.location.config).toEqual(
      expect.objectContaining({ line: 4, keyPath: 'openapi.transforms[0].command' }),
    );
    expect(spec.document.info.title).toBe('Renamed');
  });

  it('a failure stops the stage: later entries never run and earlier ones stand', async () => {
    const { spec, diagnostics } = await loadWithTransforms(
      [
        '  transforms:',
        '    - command: update',
        '      args: { target: "$.info.title", value: First }',
        '    - command: update',
        '      reason: rename a missing thing',
        '      args: { target: ["$.info.version", "$.info.missing"], value: "9" }',
        '    - command: update',
        '      args: { target: "$.info.description", value: Never }',
      ].join('\n'),
    );
    const [failed] = withCode(diagnostics, 'Transform/Failed');

    expect(failed?.message).toContain('openapi.transforms[1]');
    expect(failed?.message).toContain('rename a missing thing');
    expect(failed?.location.config).toEqual(expect.objectContaining({ line: 6 }));
    expect(spec.document.info).toEqual({ title: 'First', version: '1.0.0' });
  });

  it('an entry that leaves the document deep-equal is Transform/Useless', async () => {
    const { diagnostics } = await loadWithTransforms(
      [
        '  transforms:',
        '    - command: update',
        '      args: { target: "$.info.title", value: Accounts API }',
      ].join('\n'),
    );

    const useless = withCode(diagnostics, 'Transform/Useless');

    expect(useless).toHaveLength(1);
    expect(useless[0]?.severity).toBe(DiagnosticSeverity.note);
    expect(useless[0]?.location.config?.keyPath).toBe('openapi.transforms[0]');
  });

  it('the deprecated openapi.transformations spelling is applied and located under its own key', async () => {
    const { spec, diagnostics } = await loadWithTransforms(
      [
        '  transformations:',
        '    - command: update',
        '      args: { target: "$.info.title", value: Accounts API }',
        '    - command: update',
        '      args: { target: "$.info.version", value: "2" }',
      ].join('\n'),
    );

    expect(spec.document.info.version).toBe('2');
    expect(withCode(diagnostics, 'Transform/Useless')[0]?.location.config).toEqual(
      expect.objectContaining({ keyPath: 'openapi.transformations[0]' }),
    );
  });

  it('every written node answers configOriginOf with its entry; untouched nodes answer null', async () => {
    const { spec } = await loadWithTransforms(
      [
        '  transforms:',
        '    - command: merge',
        '      args: { target: "$.paths[\\"/users/{id}\\"].get", value: { summary: Get } }',
      ].join('\n'),
    );

    expect(spec.positions.configOriginOf('/paths/~1users~1{id}/get/summary')).toEqual(
      expect.objectContaining({ line: 4, keyPath: 'openapi.transforms[0]' }),
    );
    expect(spec.positions.configOriginOf('/paths/~1users~1{id}/get')).toBeNull();
    expect(spec.positions.positionOf('/paths/~1users~1{id}/get')).toEqual(
      expect.objectContaining({ line: 29, jsonPointer: '/paths/~1users~1{id}/get' }),
    );
  });

  it('removing an earlier array item keeps every later item at its own source line', async () => {
    const { spec } = await loadWithTransforms(
      [
        '  transforms:',
        '    - command: remove',
        '      args: { target: "$.paths./accounts.get.parameters[0]" }',
      ].join('\n'),
    );

    expect(spec.positions.positionOf('/paths/~1accounts/get/parameters/0')).toEqual(
      expect.objectContaining({ line: 15, jsonPointer: '/paths/~1accounts/get/parameters/1' }),
    );
  });

  it('a transform that breaks the spec is located at its entry, with no stale spec line', async () => {
    const { spec, diagnostics } = await loadAllowingInvalid(
      [
        '  transforms:',
        '    - command: update',
        '      args: { target: "$.components.schemas.Account.properties.name", value: { type: 42 } }',
      ].join('\n'),
    );
    const notValid = withCode(diagnostics, 'OAS/NotValid');

    expect(spec).toBeNull();
    expect(notValid.length).toBeGreaterThan(0);
    for (const { location } of notValid) {
      expect(location.config?.keyPath).toBe('openapi.transforms[0]');
      expect(location.spec?.jsonPointer).toBe('/components/schemas/Account/properties');
    }
  });

  it('an index a remove vacated and an append reused answers no stale line', async () => {
    const { spec } = await loadWithTransforms(
      [
        '  transforms:',
        '    - command: remove',
        '      args: { target: "$.paths./accounts.get.parameters[0]" }',
        '    - command: append',
        '      args:',
        '        target: "$.paths./accounts.get.parameters"',
        '        value: { name: page, in: query, schema: { type: integer } }',
      ].join('\n'),
    );

    expect(spec.positions.positionOf('/paths/~1accounts/get/parameters/1')).toBeNull();
    expect(spec.positions.positionOf('/paths/~1accounts/get/parameters/1/name')).toBeNull();
    expect(spec.positions.configOriginOf('/paths/~1accounts/get/parameters/1')).toEqual(
      expect.objectContaining({ keyPath: 'openapi.transforms[1]' }),
    );
    expect(spec.positions.positionOf('/paths/~1accounts/get/parameters/0')?.line).toBe(15);
  });

  it('a moved node keeps its source line under its new pointer', async () => {
    const { spec } = await loadWithTransforms(
      [
        '  transforms:',
        '    - command: move',
        '      args: { from: "$.components.schemas.Account", to: "$.components.schemas.Profile" }',
      ].join('\n'),
    );

    expect(spec.positions.positionOf('/components/schemas/Profile/properties/name')).toEqual(
      expect.objectContaining({
        line: 53,
        jsonPointer: '/components/schemas/Account/properties/name',
      }),
    );
    expect(spec.positions.configOriginOf('/components/schemas/Profile')).toEqual(
      expect.objectContaining({ keyPath: 'openapi.transforms[0]' }),
    );
  });

  it('transforms run before validation, so a transform can repair the spec', async () => {
    const brokenPath = join(temporaryDirectory, 'broken.yaml');
    writeFileSync(brokenPath, 'openapi: 3.0.3\ninfo: { version: "1" }\npaths: {}\n');
    const { spec, diagnostics } = await loadWithTransforms(
      [
        '  transforms:',
        '    - command: append',
        '      args: { target: "$.info", value: { title: Repaired } }',
      ].join('\n'),
      brokenPath,
    );

    expect(withCode(diagnostics, 'OAS/NotValid')).toEqual([]);
    expect(spec.document.info.title).toBe('Repaired');
    expect(spec.bundledDocument.info).toEqual({ version: '1', title: 'Repaired' });
  });
});
