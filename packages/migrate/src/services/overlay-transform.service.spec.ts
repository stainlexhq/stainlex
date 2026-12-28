import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule, type IJsonObject, isJsonObject, isJsonValue } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  NodeRemoteDocumentFetcher,
  specPointerService,
} from '@stainlex/openapi';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { OverlayTransformService } from './overlay-transform.service.js';
import { RootMergeTransformService } from './root-merge-transform.service.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const { specLoaderService, transformTargetService } = createOpenapiModule(
  yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);
const service = new OverlayTransformService(
  transformTargetService,
  specPointerService,
  new RootMergeTransformService(),
);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-overlay-transform-'));
const specPath = fileURLToPath(
  new URL('../../../../test/fixtures/openapi/transforms.yaml', import.meta.url),
);
const parsedSpec = yamlSourceService.parse(specPath, readFileSync(specPath)).data;
const spec: IJsonObject = isJsonValue(parsedSpec) && isJsonObject(parsedSpec) ? parsedSpec : {};

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** Translates overlay text against the fixture spec, as an importer reads `.speakeasy/python-overlay.yaml`. */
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
    { overlay, displayPath: '.speakeasy/python-overlay.yaml', spec },
    collector,
  );
  return { transforms, collector };
}

/** An Overlay 1.0.0 document holding the given action lines. */
function overlayOf(...actionLines: readonly string[]): string {
  return ['overlay: 1.0.0', 'actions:', ...actionLines].join('\n');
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

  it('translates an update on an object into a merge whose reason names the file, index and description', () => {
    const { transforms } = translate(
      overlayOf('  - target: $.info', '    description: Retitle', '    update: { title: Mapped }'),
    );

    expect(transforms).toEqual([
      {
        command: 'merge',
        reason: '.speakeasy/python-overlay.yaml action 0: Retitle',
        args: { target: '$.info', value: { title: 'Mapped' } },
      },
    ]);
  });

  it('translates an update on an array into an append of the one entry, a list entry included', () => {
    const { transforms, collector } = translate(
      overlayOf(
        "  - target: $.paths['/accounts'].get.parameters",
        '    update: { name: expand, in: query, schema: { type: string } }',
        "  - target: $.paths['/accounts'].get.parameters",
        '    update: [one, two]',
      ),
    );

    expect(collector.list()).toEqual([]);
    expect(transforms.map((transform) => transform.command)).toEqual(['append', 'append']);
    expect(transforms[0]?.args).toEqual({
      target: "$.paths['/accounts'].get.parameters",
      value: [{ name: 'expand', in: 'query', schema: { type: 'string' } }],
    });
    expect(transforms[1]?.args).toEqual({
      target: "$.paths['/accounts'].get.parameters",
      value: [['one', 'two']],
    });
  });

  it.each([
    ['a filter', '$.paths[?(@.get)].get', 'filter'],
    ['recursive descent', '$..deprecated', 'recursive descent'],
    ['a slice', '$.servers[0:2]', 'outside'],
    ['a quoted ]', "$.paths['a]b']", 'outside'],
    ['a quoted ;', "$.paths['/a;b'].get", 'outside'],
    ['a quoted (', "$.paths['(1)']", 'outside'],
    ['a quoted ^', "$.paths['^']", 'outside'],
    ['a quoted %', "$.paths['%@%']", 'outside'],
    ['a quoted [', "$.paths['/v1/[id]'].get", 'outside'],
    ['a quoted ~', "$.paths['~']", 'outside'],
  ])('refuses %s as Import/UntranslatableOverlay naming the file and index', (_, target, why) => {
    const { transforms, collector } = translate(
      overlayOf(
        '  - target: $.info.description',
        '    remove: true',
        `  - target: ${JSON.stringify(target)}`,
        '    remove: true',
      ),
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

  it('refuses a non-object update on an object, a target that selects nothing, and an empty action', () => {
    const { transforms, collector } = translate(
      overlayOf(
        '  - target: $.info',
        '    update: { title: kept }',
        '  - target: $.info',
        '    update: [one]',
        '  - target: $.tags',
        '    update: { name: extra }',
        '  - target: $.info',
      ),
    );

    expect(transforms).toHaveLength(1);
    expect(collector.list().map(({ message }) => message)).toEqual([
      expect.stringContaining('action 1 cannot become a transform: its `update` is not an object'),
      expect.stringContaining(
        'action 2 cannot become a transform: its target `$.tags` selects nothing',
      ),
      expect.stringContaining('action 3 cannot become a transform: the action has neither'),
    ]);
  });

  it('translates an update of the root into one entry per root key, as no transform targets the root', () => {
    const { transforms, collector } = translate(
      overlayOf(
        '  - target: $',
        '    update:',
        '      info: { description: All of it }',
        '      x-owner: { team: garden }',
      ),
    );

    expect(collector.list()).toEqual([]);
    expect(transforms.map(({ command, args }) => [command, args])).toEqual([
      ['merge', { target: '$.info', value: { description: 'All of it' } }],
      ['copy', { from: '$.info', to: "$['x-owner']" }],
      ['update', { target: "$['x-owner']", value: { team: 'garden' } }],
    ]);
  });

  it('refuses removing the root, and an action field Overlay 1.0 does not define', () => {
    const { transforms, collector } = translate(
      overlayOf(
        '  - target: $',
        '    remove: true',
        '  - target: $.info',
        '    update: { title: x }',
        '    copy: $.info.title',
        '  - target: $.info',
        '    x-note: kept',
        '    update: { title: y }',
      ),
    );

    expect(transforms).toHaveLength(1);
    expect(collector.list().map(({ message }) => message)).toEqual([
      expect.stringContaining('action 0 cannot become a transform: it removes the root'),
      expect.stringContaining('action 1 cannot become a transform: it carries `copy`'),
    ]);
  });

  it('refuses a file with no actions list, or another Overlay version', () => {
    expect(translate('overlay: 1.0.0\n').collector.list()[0]?.message).toContain(
      'no `actions` list',
    );
    const later = translate('overlay: 1.1.0\nactions: []\n');

    expect(later.transforms).toEqual([]);
    expect(later.collector.list()[0]?.message).toContain('version is not 1.0.x');
  });

  it('the produced transforms run through @stainlex/openapi on a fixture spec', async () => {
    const { transforms } = translate(
      overlayOf(
        "  - target: $.paths['/accounts'].get.description",
        '    remove: true',
        "  - target: $.paths['/users/{id}'].get",
        '    update: { summary: Fetch one user }',
        "  - target: $.paths['/accounts'].get.parameters",
        '    update: { name: expand, in: query, schema: { type: string } }',
      ),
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
    const loaded = await specLoaderService.load(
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
    expect(loaded?.document.paths?.['/accounts']?.get?.description).toBeUndefined();
    expect(loaded?.document.paths?.['/users/{id}']?.get?.summary).toBe('Fetch one user');
    expect(loaded?.document.paths?.['/accounts']?.get?.parameters?.at(-1)).toEqual(
      expect.objectContaining({ name: 'expand' }),
    );
  });
});
