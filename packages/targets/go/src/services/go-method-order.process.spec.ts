import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** A spec with one operation per method the config below names. */
const cardsSpec = `openapi: 3.0.3
info: { title: Cards API, version: 1.0.0 }
paths:
  /cards:
    get:
      operationId: listCards
      responses: { '200': { description: ok } }
    post:
      operationId: createCard
      responses: { '200': { description: ok } }
  /cards/{card_id}:
    get:
      operationId: getCard
      parameters:
        - { name: card_id, in: path, required: true, schema: { type: string } }
      responses: { '200': { description: ok } }
    patch:
      operationId: updateCard
      parameters:
        - { name: card_id, in: path, required: true, schema: { type: string } }
      responses: { '200': { description: ok } }
    delete:
      operationId: deleteCard
      parameters:
        - { name: card_id, in: path, required: true, schema: { type: string } }
      responses: { '200': { description: ok } }
  /cards/{card_id}/zap:
    post:
      operationId: zapCard
      parameters:
        - { name: card_id, in: path, required: true, schema: { type: string } }
      responses: { '200': { description: ok } }
  /cards/{card_id}/archive:
    post:
      operationId: archiveCard
      parameters:
        - { name: card_id, in: path, required: true, schema: { type: string } }
      responses: { '200': { description: ok } }
`;

/** The config, with its methods in an order that is neither the output's nor alphabetical. */
const cardsConfig = `organization: { name: cardco }
environments:
  production: https://api.cards.invalid
resources:
  cards:
    methods:
      zap: post /cards/{card_id}/zap
      delete: delete /cards/{card_id}
      list: get /cards
      update: patch /cards/{card_id}
      retrieve: get /cards/{card_id}
      archive: post /cards/{card_id}/archive
      create: post /cards
targets:
  go: { package_name: cardco, options: { go_module_path_override: example.invalid/cardco-go } }
`;

/**
 * Lists the methods a Go service file declares, in file order.
 *
 * @param source - the file.
 * @returns each method's name.
 */
function listMethodNames(source: string): string[] {
  return [...source.matchAll(/^func \(r \*CardService\) ([A-Z]\w*)\(/gm)].map(
    (match) => match[1] ?? '',
  );
}

describe('The order of a resource methods in the Go SDK (M7 parity round 3, GO3)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-method-order-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of the cards spec and a config.
   *
   * @param configYaml - the config.
   * @returns the model.
   */
  async function buildModel(configYaml: string): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), cardsSpec);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  it('GO3: writes create, retrieve, update, list, delete, then the others by config name (O, L, K, H, A)', async () => {
    for (const configYaml of [
      cardsConfig,
      cardsConfig.replace(
        'go_module_path_override: example.invalid/cardco-go',
        'go_module_path_override: example.invalid/cardco-go, enable_v2: true',
      ),
    ]) {
      const files = await goWriter.write(await buildModel(configYaml), context);

      const source = files.find(({ path }) => path === 'card.go')?.content ?? '';

      expect(listMethodNames(source)).toEqual([
        'New',
        'Get',
        'Update',
        'List',
        'Delete',
        'Archive',
        'Zap',
      ]);
    }
  });
});
