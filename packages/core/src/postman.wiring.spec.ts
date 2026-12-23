import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DomainException } from '@stainlex/diagnostics';
import type { IMonitorBuildSource } from '@stainlex/monitor';
import {
  OpenApiToPostmanCollectionConverter,
  PostmanConverterMissingException,
} from '@stainlex/postman';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { PostmanCollectionSchemaService } from '../../postman/src/services/postman-collection-schema.service.js';
import { requireSeeded } from '../../postman/src/services/postman-converter.spec-support.js';
import type { IPostmanEnvironment } from '../../postman/src/interfaces/i-postman-environment.js';
import type { TPostmanItem } from '../../postman/src/interfaces/i-postman-folder.js';
import { createStainlexCore } from './core.module.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';

/** The acme M0 fixture: a workspace, a config and a spec that build. */
const acmeDirectory = fileURLToPath(new URL('../../../test/fixtures/acme/m0/', import.meta.url));

/** The cards fixture: two resources, one nested, and four credential options over three schemes. */
const cardsDirectory = fileURLToPath(
  new URL('../../../test/fixtures/monitor/cards/', import.meta.url),
);

/** The fixed ports every core here is built with. */
const fixedOptions: ICoreOptions = {
  clock: { now: () => new Date(0) },
  random: { nextFloat: () => 0.5 },
};

/**
 * A build source starting in a directory, with every input discovered.
 *
 * @param startDirectory - where discovery starts.
 * @returns the source.
 */
function createBuildSource(startDirectory: string): IMonitorBuildSource {
  return {
    startDirectory,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
  };
}

describe('createPostmanMethods (F49, task 1408)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-postman-wiring-'));

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('throws the build failure and writes nothing when there is no config, as lint does', async () => {
    const { postman } = createStainlexCore(fixedOptions);

    const generating = postman.generate({
      buildSource: createBuildSource(temporaryRoot),
      outputDirectory: 'postman',
      isDryRun: false,
    });

    await expect(generating).rejects.toBeInstanceOf(DomainException);
    expect(readdirSync(temporaryRoot)).toEqual([]);
  });

  it('fails with the build diagnostics when the spec does not load', async () => {
    const startDirectory = mkdtempSync(join(temporaryRoot, 'broken-spec-'));
    cpSync(acmeDirectory, startDirectory, { recursive: true });
    writeFileSync(join(startDirectory, 'openapi.yml'), 'openapi: [unclosed\n');

    const outcome = await createStainlexCore(fixedOptions).postman.generate({
      buildSource: createBuildSource(startDirectory),
      outputDirectory: 'postman',
      isDryRun: false,
    });

    expect(outcome.isFailing).toBe(true);
    expect(outcome.diagnostics.length).toBeGreaterThan(0);
    expect(readdirSync(startDirectory)).not.toContain('postman');
  });

  it('converts the transformed spec through an overriding converter part', async () => {
    const missing = new PostmanConverterMissingException('/cache', 'no marker.');
    const convert = vi.fn(() => Promise.reject(missing));
    const { postman } = createStainlexCore({
      ...fixedOptions,
      postmanPartOverrides: { converter: { convert } },
    });

    await expect(
      postman.generate({
        buildSource: createBuildSource(acmeDirectory),
        outputDirectory: 'postman',
        isDryRun: true,
      }),
    ).rejects.toBe(missing);
    expect(convert).toHaveBeenCalledTimes(1);
  });

  it('generates the cards collection through the real pipeline and the seeded converter', async () => {
    const startDirectory = mkdtempSync(join(temporaryRoot, 'cards-'));
    cpSync(cardsDirectory, startDirectory, { recursive: true });
    const consoleError = vi.spyOn(console, 'error');
    const consoleWarn = vi.spyOn(console, 'warn');
    const { postman } = createStainlexCore({
      ...fixedOptions,
      postmanPartOverrides: { converter: new OpenApiToPostmanCollectionConverter(requireSeeded()) },
    });

    const outcome = await postman.generate({
      buildSource: createBuildSource(startDirectory),
      outputDirectory: 'postman/',
      isDryRun: false,
    });
    const outputPath = join(startDirectory, 'postman');
    const collection = new PostmanCollectionSchemaService().requireValidCollection(
      readFileSync(join(outputPath, 'monitor-cards-api.postman_collection.json'), 'utf8'),
    );
    const environment = JSON.parse(
      readFileSync(
        join(outputPath, 'monitor-cards-api.production.postman_environment.json'),
        'utf8',
      ),
    ) as IPostmanEnvironment;

    expect(outcome).toMatchObject({
      files: [
        'postman/monitor-cards-api.postman_collection.json',
        'postman/monitor-cards-api.production.postman_environment.json',
      ],
      requestCount: 4,
      folderCount: 3,
      endpointsNotInSdk: 2,
      diagnostics: [],
      isFailing: false,
    });
    expect(toShape(collection.item)).toEqual([
      ['cards', ['cards.retrieve', 'cards.list', 'cards.create']],
      ['accounts', [['cards', ['accounts.cards.list']]]],
    ]);
    expect(collection.auth?.type).toBe('bearer');
    expect(environment.values.map(({ key, value }) => [key, value])).toEqual([
      ['baseUrl', 'https://api.cards.invalid'],
      ['bearerToken', ''],
      ['apiKey', ''],
      ['user', ''],
      ['pass', ''],
    ]);
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
  });
});

/** A folder's name with its children's: a folder as `[name, children]`, a request as its name. */
type TShape = string | [string, TShape[]];

/** Reduces items to their names and nesting. */
function toShape(items: readonly TPostmanItem[]): TShape[] {
  return items.map((item) =>
    'item' in item ? [item.name ?? '', toShape(item.item)] : (item.name ?? ''),
  );
}
