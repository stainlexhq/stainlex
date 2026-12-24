import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule, type IJsonObject } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { OverlayTransformService } from './overlay-transform.service.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const { specLoaderService } = createOpenapiModule(
  yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);
const service = new OverlayTransformService();
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-overlay-transform-'));
const specPath = fileURLToPath(
  new URL('../../../../test/fixtures/openapi/transforms.yaml', import.meta.url),
);

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** Translates overlay text, as an importer reads `.speakeasy/python-overlay.yaml`. */
function translate(overlayText: string): {
  transforms: readonly IJsonObject[];
  collector: DiagnosticCollector;
} {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const overlay = yamlSourceService.parse(
    '/repo/.speakeasy/python-overlay.yaml',
    new TextEncoder().encode(overlayText),
  );
  const transforms = service.translate(
    { overlay, displayPath: '.speakeasy/python-overlay.yaml' },
    collector,
  );
  return { transforms, collector };
}

/**
 * The shape from Speakeasy §3 describes for Mistral's `python-overlay.yaml`: one `remove` action on
 * an operation's `deprecated` flag (the pin records the file's path and hash, not its bytes).
 */
const mistralShape = [
  'overlay: 1.0.0',
  'info:',
  '  title: Python overlay',
  '  version: 0.0.1',
  'actions:',
  "  - target: $.paths['/v1/chat/completions'].post.deprecated",
  '    remove: true',
  '',
].join('\n');

describe('OverlayTransformService', () => {
  it("translates Mistral's python-overlay.yaml shape: one remove", () => {
    const { transforms, collector } = translate(mistralShape);

    expect(collector.list()).toEqual([]);
    expect(transforms).toEqual([
      {
        command: 'remove',
        reason: '.speakeasy/python-overlay.yaml action 0',
        args: { target: "$.paths['/v1/chat/completions'].post.deprecated" },
      },
    ]);
  });

  it('translates an update into a merge whose reason names the file, index and description', () => {
    const { transforms } = translate(
      [
        'overlay: 1.0.0',
        'actions:',
        '  - target: $.info',
        '    description: Retitle',
        '    update: { title: Mapped }',
      ].join('\n'),
    );

    expect(transforms).toEqual([
      {
        command: 'merge',
        reason: '.speakeasy/python-overlay.yaml action 0: Retitle',
        args: { target: '$.info', value: { title: 'Mapped' } },
      },
    ]);
  });

  it.each([
    ['a filter', '$.paths[?(@.get)].get', 'filter'],
    ['recursive descent', '$..deprecated', 'recursive descent'],
    ['a slice', '$.servers[0:2]', 'selector outside'],
  ])('refuses %s as Import/UntranslatableOverlay naming the file and index', (_, target, why) => {
    const { transforms, collector } = translate(
      [
        'overlay: 1.0.0',
        'actions:',
        '  - target: $.info',
        '    remove: true',
        `  - target: "${target}"`,
        '    remove: true',
      ].join('\n'),
    );
    const [finding] = collector.list();

    expect(transforms).toHaveLength(1);
    expect(collector.list()).toHaveLength(1);
    expect(finding?.code).toBe('Import/UntranslatableOverlay');
    expect(finding?.severity).toBe(DiagnosticSeverity.error);
    expect(finding?.message).toContain('.speakeasy/python-overlay.yaml action 1');
    expect(finding?.message).toContain(why);
    expect(finding?.location.config).toEqual(
      expect.objectContaining({
        file: '/repo/.speakeasy/python-overlay.yaml',
        line: 5,
        keyPath: 'actions.1',
      }),
    );
  });

  it('refuses an update that is not an object, and an action with neither update nor remove', () => {
    const { transforms, collector } = translate(
      [
        'overlay: 1.0.0',
        'actions:',
        '  - target: $.tags',
        '    update: { name: extra }',
        '  - target: $.servers',
        '    update: [one]',
        '  - target: $.info',
      ].join('\n'),
    );

    expect(transforms).toHaveLength(1);
    expect(collector.list().map(({ message }) => message)).toEqual([
      expect.stringContaining('action 1 cannot become a transform: its `update` is not an object'),
      expect.stringContaining('action 2 cannot become a transform: the action has neither'),
    ]);
  });

  it('refuses a file with no actions list', () => {
    const { transforms, collector } = translate('overlay: 1.0.0\n');

    expect(transforms).toEqual([]);
    expect(collector.list()[0]?.code).toBe('Import/UntranslatableOverlay');
  });

  it('the produced transforms run through @stainlex/openapi on a fixture spec', async () => {
    const { transforms } = translate(
      [
        'overlay: 1.0.0',
        'actions:',
        "  - target: $.paths['/accounts'].get.description",
        '    remove: true',
        "  - target: $.paths['/users/{id}'].get",
        '    update: { summary: Fetch one user }',
      ].join('\n'),
    );
    const configPath = join(temporaryDirectory, 'stainless.yml');
    writeFileSync(
      configPath,
      new YamlEditService().stringify(
        { organization: { name: 'acme' }, openapi: { transforms } },
        [],
      ),
    );
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const configDocument = configModule.configLoaderService.load(configPath, collector);
    const config = configModule.configValidationService.validate(configDocument, collector);
    const spec = await specLoaderService.load(
      {
        specPaths: [specPath],
        allowRemoteRefs: false,
        readPaths: [],
        transforms: config?.openapi?.transforms ?? [],
        configPositions: configDocument.positions,
      },
      collector,
    );

    expect(collector.list().filter(({ code }) => code.startsWith('Transform/'))).toEqual([]);
    expect(spec?.document.paths?.['/accounts']?.get?.description).toBeUndefined();
    expect(spec?.document.paths?.['/users/{id}']?.get?.summary).toBe('Fetch one user');
  });
});
