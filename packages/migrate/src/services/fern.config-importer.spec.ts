import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, type DiagnosticCollector } from '@stainlex/diagnostics';
import { afterAll, describe, expect, it } from 'vitest';

import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import {
  configLoaderService,
  configValidationService,
  createCollector,
  createContext,
  fernImporter,
} from './fern-import.spec-support.js';

const fixtures = fileURLToPath(new URL('../../../../test/fixtures/import/fern/', import.meta.url));
const pinnedFiles = fileURLToPath(
  new URL(
    '../../../../test/reference/.cache/private-gpt-fern-a140cf5c-source/fern/',
    import.meta.url,
  ),
);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-fern-import-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** Detects and plans the project in a directory. */
async function plan(
  directory: string,
  context: Partial<IImportContext> = {},
): Promise<{ result: IImportPlan; collector: DiagnosticCollector }> {
  const collector = createCollector();
  const match = fernImporter.detect({ startDirectory: directory });
  if (match === null) {
    throw new Error(`no Fern project in ${directory}`);
  }
  const result = await fernImporter.plan(match, createContext(directory, context), collector);
  return { result, collector };
}

/** The codes of a collector's findings, in order. */
function codesOf(collector: DiagnosticCollector): string[] {
  return collector.list().map(({ code }) => code);
}

/** Loads and validates a planned config, and returns its Error and Fatal findings. */
function validate(text: string | null): number {
  const collector = createCollector();
  const document = configLoaderService.loadBytes(
    '/repo/stainlex.yml',
    new TextEncoder().encode(text ?? ''),
    collector,
  );
  configValidationService.validate(document, collector);
  return collector
    .list()
    .filter(
      ({ severity }) =>
        severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
    ).length;
}

describe('FernConfigImporter', () => {
  it('finds no project without fern/fern.config.json', () => {
    expect(fernImporter.detect({ startDirectory: temporaryDirectory })).toBeNull();
  });

  it.skipIf(!existsSync(join(pinnedFiles, 'generators.yml')))(
    'imports the private-gpt pin: one Python target, every setting explained',
    async () => {
      const project = join(temporaryDirectory, 'private-gpt');
      mkdirSync(join(project, 'fern', 'openapi'), { recursive: true });
      for (const name of ['fern.config.json', 'generators.yml', 'docs.yml']) {
        cpSync(join(pinnedFiles, name), join(project, 'fern', name));
      }
      writeFileSync(
        join(project, 'fern', 'openapi', 'openapi.json'),
        JSON.stringify({
          openapi: '3.1.0',
          info: { title: 'PrivateGPT', version: '1' },
          paths: {},
        }),
      );
      const { result, collector } = await plan(project);
      const codes = codesOf(collector);

      // The import name Fern never gives is guessed by the pipeline, for every source alike.
      expect(codes).not.toContain('Import/MissingValue');
      expect(codes.filter((code) => code === 'Import/NotImported')).toHaveLength(4);
      expect(codes).toContain('Import/Guessed');
      expect(result.configText).toContain('name: privategpt');
      expect(result.configText).toContain('python:');
      const workspace: unknown = JSON.parse(result.workspaceFile ?? '{}');
      expect(workspace).toEqual({
        openapi_spec: '../fern/openapi/openapi.json',
        stainless_config: '../stainlex.yml',
        targets: {
          python: {
            output_path: posix.relative(
              posix.join(project.replaceAll('\\', '/'), '.stainlex'),
              posix.join(project.replaceAll('\\', '/'), '..', 'pgpt-sdk', 'python'),
            ),
          },
        },
      });
      expect(result.fileChanges).toEqual([]);
    },
  );

  it('reads sdk-config.yml: package names, repositories and output paths per target', async () => {
    const directory = join(fixtures, 'sdk-config');
    const { result, collector } = await plan(directory);

    expect(result.configText).toContain('package_name: "@plant-store/sdk"');
    expect(result.configText).toContain(
      'production_repo: your-organization/plant-store-typescript',
    );
    expect(result.configText).toContain('project_name: plant-store');
    expect(result.configText).not.toContain('swift');
    expect(validate(result.configText)).toBe(0);
    expect(JSON.parse(result.workspaceFile ?? '{}')).toMatchObject({
      targets: { python: { output_path: '../sdks/python' } },
    });
    expect(
      collector
        .list()
        .filter(({ code }) => code === 'Import/NoEquivalent')
        .map(({ message }) => message),
    ).toEqual([expect.stringContaining('`swift` target has no stainlex target')]);
    expect(
      collector
        .list()
        .filter(({ code }) => code === 'Import/NotImported')
        .map(({ message }) => message),
    ).toEqual([
      expect.stringContaining('5.218.2'),
      expect.stringContaining('`replay`'),
      expect.stringContaining('`docs`'),
    ]);
  });

  it('refuses a project with two APIs until --api picks one', async () => {
    const directory = join(fixtures, 'two-apis');
    const refused = await plan(directory);
    expect(refused.collector.list().map(({ code, severity }) => [code, severity])).toEqual([
      ['Import/MultipleApis', DiagnosticSeverity.error],
    ]);
    expect(refused.result.configText).toBeNull();

    const { result, collector } = await plan(directory, { apiName: 'beta' });
    expect(result.configText).toContain('package_name: "@plantstore/beta"');
    expect(codesOf(collector)).not.toContain('Import/MultipleApis');
  });

  it('stops on a Fern Definition with the export command', async () => {
    const { result, collector } = await plan(join(fixtures, 'definition'));
    const fatal = collector.list().find(({ code }) => code === 'Import/UnsupportedSourceFormat');
    expect(fatal?.severity).toBe(DiagnosticSeverity.fatal);
    expect(fatal?.fix).toContain('fern export path/to/openapi.yml');
    expect(result.configText).toBeNull();
  });

  it.each(['cli-generator', 'cli-generator-legacy'])(
    'maps the CLI of %s: its binary name and tap, and names the rest',
    async (fixtureName) => {
      const { result, collector } = await plan(join(fixtures, fixtureName));
      const text = result.configText ?? '';

      expect(text).toContain('binary_name: plants');
      expect(text).toContain('tap_repo: plantstore/homebrew-tap');
      expect(text).toContain('production_repo: plantstore/plants-cli');
      expect(validate(text)).toBe(0);
      const messages = collector
        .list()
        .filter(({ code }) => code === 'Import/NoEquivalent')
        .map(({ message }) => message);
      expect(messages).toContainEqual(
        expect.stringContaining('Rust project; the stainlex CLI target generates Go'),
      );
      const [unmapped] = messages.filter((message) => message.includes('does not carry over'));
      expect(unmapped).toMatch(/`(generation|config)\.rootGroup`/);
      expect(unmapped).toMatch(/`(output|config)\.distribution\.scoop`/);
      expect(unmapped).toMatch(/`(output|config)\.distribution\.homebrew\.formula`/);
      expect(unmapped).toMatch(/`(package\.license|config\.packageIdentity)`/);
      expect(messages.join(' ')).not.toMatch(/binaryName|homebrew\.tap|no stainlex target/);
      expect(
        collector
          .list()
          .filter(({ code }) => code === 'Import/NotImported')
          .map(({ message }) => message),
      ).toContainEqual(expect.stringContaining('generator version 0.72.2'));
    },
  );

  it('turns overrides and overlays into transforms, in the order Fern applies them', async () => {
    const { result, collector } = await plan(join(fixtures, 'overrides'));
    const text = result.configText ?? '';

    expect(text.indexOf('fern/overrides.yml')).toBeGreaterThan(-1);
    expect(text.indexOf('fern/overlays.yml action 0')).toBeGreaterThan(
      text.indexOf('fern/overrides.yml'),
    );
    expect(text).toContain('command: merge');
    expect(text).toContain('command: remove');
    expect(text).toContain('package_name: "@plantstore/sdk"');
    expect(
      collector.list().filter(({ severity }) => severity === DiagnosticSeverity.fatal),
    ).toEqual([]);
    expect(validate(text)).toBe(0);
  });

  it('runs the Fern annotations over a project whose override adds one', async () => {
    const { result, collector } = await plan(join(fixtures, 'annotations'));
    const text = result.configText ?? '';

    expect(text).toContain('command: merge');
    expect(text).toContain('fern/overrides.yml');
    expect(text).toContain('fern/overlays.yml action 0');
    expect(text).toContain('overridden:');
    expect(text).toContain('plants:');
    expect(text).toContain('unspecified_endpoints:');
    expect(text).toContain('package_name: "@plantstore/sdk"');
    expect(
      collector.list().filter(({ severity }) => severity === DiagnosticSeverity.fatal),
    ).toEqual([]);
    expect(validate(text)).toBe(0);
  });

  it('plans the same bytes on every run and writes nothing', async () => {
    const first = await plan(join(fixtures, 'overrides'));
    const second = await plan(join(fixtures, 'overrides'));
    expect(second.result).toEqual(first.result);
    expect(existsSync(join(fixtures, 'annotations', 'stainlex.yml'))).toBe(false);
  });
});
