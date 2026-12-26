import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { goPhase3Owner } from '../constants/go-written-scope.constant.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** The four shared streaming fixtures. */
const streamingFixtures = [
  'streaming',
  'streaming-default',
  'streaming-handlers',
  'streaming-jsonl',
];

/** The Go target a fixture copy gets, on v2 unless `enable_v2` is left off. */
const goTargetConfig = (isV2: boolean): string =>
  `go: { package_name: conformance, options: { go_module_path_override: conformance.invalid/acme-go${isV2 ? ', enable_v2: true' : ''} } }`;

describe('the shared streaming fixtures with a Go target (M5 task 456)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-streaming-fixture-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Builds a copy of a fixture's model with Go as its only target, its config edited. */
  async function buildGoModel(
    fixture: string,
    isV2: boolean,
    editConfig: (config: string) => string = (config) => config,
    editSpec: (spec: string) => string = (spec) => spec,
  ): Promise<ISdkModel> {
    const source = join(repositoryRoot, 'packages/conformance/fixtures', fixture);
    const directory = join(
      root,
      `${fixture}-${isV2 ? 'v2' : 'v1'}-${String(Math.random()).slice(2)}`,
    );
    mkdirSync(directory);
    const spec = readFileSync(join(source, 'openapi.yml'), 'utf8');
    writeFileSync(join(directory, 'openapi.yml'), editSpec(spec));
    const config = readFileSync(join(source, 'stainless.yml'), 'utf8').replace(
      /typescript: \{[^}]*\}/,
      goTargetConfig(isV2),
    );
    writeFileSync(join(directory, 'stainless.yml'), editConfig(config));
    return buildFixtureModel(directory, ['go']);
  }

  it.each(streamingFixtures)('writes every method of %s on v2, refusing none', async (fixture) => {
    const { shapes } = goWriter.inspect(await buildGoModel(fixture, true));

    expect(shapes).toEqual([]);
  });

  it.each(streamingFixtures)(
    'refuses each streaming method of %s on v1 as NotYetWritten, owned by phase 3',
    async (fixture) => {
      const { shapes } = goWriter.inspect(await buildGoModel(fixture, false));

      expect(shapes.length).toBeGreaterThan(0);
      expect(shapes.map(({ kind }) => kind)).toEqual(
        shapes.map(() => UnwritableShapeKind.notYetWritten),
      );
      expect(shapes.map(({ owner }) => owner)).toEqual(shapes.map(() => goPhase3Owner));
      for (const { description } of shapes) {
        expect(description).toMatch(
          /^method [a-z]+\.[a-z]+: streaming on v1, which no pinned v1 Go SDK shows \(task 440\)$/,
        );
      }
    },
  );

  it('writes the dual-mode create as New and NewStreaming, the params without the stream switch, as snapshotted', async () => {
    const files = await goWriter.write(await buildGoModel('streaming', true), context);

    expect(files.find(({ path }) => path === 'message.go')?.content).toMatchSnapshot('message.go');
    expect(files.find(({ path }) => path === 'batch.go')?.content).toMatchSnapshot('batch.go');
    expect(files.map(({ path }) => path)).toContain('packages/jsonl/jsonl.go');
  });

  it('writes a stream no param switches on as <Method>Streaming with an Accept header, and ships no jsonl package without a JSON Lines method', async () => {
    const files = await goWriter.write(await buildGoModel('streaming-handlers', true), context);

    expect(files.find(({ path }) => path === 'event.go')?.content).toMatchSnapshot('event.go');
    expect(files.map(({ path }) => path)).not.toContain('packages/jsonl/jsonl.go');
  });

  it('asks for a JSON Lines stream by the media type its spec names (R-K)', async () => {
    const model = await buildGoModel('streaming', true, undefined, (spec) =>
      spec.replaceAll('application/x-jsonl', 'application/x-ndjson'),
    );
    const files = await goWriter.write(model, context);

    expect(files.find(({ path }) => path === 'batch.go')?.content).toContain(
      'option.WithHeader("Accept", "application/x-ndjson")',
    );
  });

  it('refuses the shapes no pin shows on v2, each by name', async () => {
    const skipped = await buildGoModel('streaming-handlers', true, (config) =>
      config.replace(
        'streaming: { param_discriminator: null }',
        'streaming: { param_discriminator: null, skip: [go] }',
      ),
    );
    const dualJsonLines = await buildGoModel('streaming', true, (config) =>
      config.replace(
        '{ type: jsonl, param_discriminator: null }',
        '{ type: jsonl, param_discriminator: limit }',
      ),
    );

    expect(goWriter.inspect(skipped).shapes.map(({ description }) => description)).toEqual([
      'method events.stream: streaming skipped for Go',
    ]);
    expect(goWriter.inspect(dualJsonLines).shapes.map(({ description }) => description)).toContain(
      'method batches.results: a JSON Lines stream a param switches on, which no pinned Go SDK shows',
    );
  });
});
