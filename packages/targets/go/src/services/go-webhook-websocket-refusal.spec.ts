import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const goTargetConfig =
  'go: { package_name: conformance, options: { go_module_path_override: conformance.invalid/acme-go, enable_v2: true } }';

describe('the Go refusal of webhooks and WebSockets (M5 task 459, by task 440)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-refusal-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Builds a conformance fixture's model with Go as its only target, editing its config. */
  async function buildGoModel(
    fixture: string,
    editConfig: (config: string) => string = (config) => config,
  ): Promise<ISdkModel> {
    const source = join(repositoryRoot, 'packages/conformance/fixtures', fixture);
    const directory = join(root, `${fixture}-${String(Math.random()).slice(2)}`);
    mkdirSync(directory);
    copyFileSync(join(source, 'openapi.yml'), join(directory, 'openapi.yml'));
    const config = readFileSync(join(source, 'stainless.yml'), 'utf8').replace(
      /typescript: \{[^}]*\}/,
      goTargetConfig,
    );
    writeFileSync(join(directory, 'stainless.yml'), editConfig(config));
    return buildFixtureModel(directory, ['go']);
  }

  it('refuses a webhook-unwrap resource as NotYetWritten owned by phase 3, naming webhooks', async () => {
    const { shapes } = goWriter.inspect(await buildGoModel('webhooks'));

    expect(shapes).toMatchObject([
      {
        kind: UnwritableShapeKind.notYetWritten,
        owner: goPhase3Owner,
        configKeyPath: 'resources.webhooks',
        description:
          'resource webhooks: webhook-unwrap methods, which no pinned v2 SDK shows and whose one v1 instance needs standard-webhooks seeded (ON-50)',
      },
    ]);
    expect(goPhase3Owner).toBe('phase 4, re-check on new evidence');
  });

  it('refuses a WebSocket method as NotYetWritten owned by phase 3, naming WebSockets', async () => {
    const { shapes } = goWriter.inspect(await buildGoModel('websocket'));
    const refusals = shapes.filter(({ description }) => description.includes('WebSocket'));

    expect(refusals).toMatchObject([
      {
        kind: UnwritableShapeKind.notYetWritten,
        owner: goPhase3Owner,
        configKeyPath: 'resources.realtime.methods.connect',
        description: 'resource realtime: a WebSocket method, which no pinned SDK shows',
      },
    ]);
  });

  it('writes no refusal for a webhook or WebSocket method Go is excluded from', async () => {
    const skipped = (config: string): string =>
      config
        .replace(/type: webhook_unwrap,/g, 'type: webhook_unwrap, skip: [go],')
        .replace('type: webhook_unwrap\n', 'type: webhook_unwrap\n        skip: [go]\n')
        .replace('type: websocket\n', 'type: websocket\n        skip: [go]\n');
    const webhookShapes = goWriter.inspect(await buildGoModel('webhooks', skipped)).shapes;
    const socketShapes = goWriter.inspect(await buildGoModel('websocket', skipped)).shapes;

    expect(
      [...webhookShapes, ...socketShapes].filter(({ owner }) => owner === goPhase3Owner),
    ).toEqual([]);
  });
});
