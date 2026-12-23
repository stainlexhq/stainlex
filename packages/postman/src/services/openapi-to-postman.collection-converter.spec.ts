import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { JsonValue } from '@stainlex/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  postmanConverterFakerModule,
  postmanFakerSeed,
} from '../constants/postman-converter.constant.js';
import { PostmanConversionFailedException } from '../exceptions/postman-conversion-failed.exception.js';
import { PostmanConverterMissingException } from '../exceptions/postman-converter-missing.exception.js';
import type { IConverterFaker } from '../interfaces/i-converter-module.js';
import { OpenApiToPostmanCollectionConverter } from './openapi-to-postman.collection-converter.js';
import { computePinnedSetupKey } from './postman-converter-marker.function.js';
import { requireSeeded, withoutIds } from './postman-converter.spec-support.js';
import { SeededRandom } from './seeded.random.js';

const fixturePath = fileURLToPath(
  new URL('../../test/fixtures/cards.openapi.json', import.meta.url),
);

/** The fixture's OpenAPI document. */
async function readDocument(): Promise<JsonValue> {
  const { readFile } = await import('node:fs/promises');
  return JSON.parse(await readFile(fixturePath, 'utf8')) as JsonValue;
}

/** A fake converter written to disk: the installed directory and the pinned directory its marker matches. */
interface IFakeConverterInstall {
  directory: string;
  pinned: string;
}

describe('OpenApiToPostmanCollectionConverter (F49, task 1403)', () => {
  const emptyDirectories: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const directory of emptyDirectories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  /**
   * Installs a fake converter whose marker matches a fake pinned lock.
   *
   * @param indexSource - the package's `index.js`.
   * @returns the installed directory and the pinned directory its marker matches.
   */
  function writeFakeConverter(indexSource: string): IFakeConverterInstall {
    const root = mkdtempSync(join(tmpdir(), 'stainlex-postman-fake-'));
    emptyDirectories.push(root);
    const lock = '{"lockfileVersion":3}';
    const pinned = join(root, 'pinned');
    const directory = join(root, 'installed');
    const packageDirectory = join(directory, 'node_modules', 'openapi-to-postmanv2');
    mkdirSync(pinned);
    mkdirSync(join(packageDirectory, 'assets'), { recursive: true });
    writeFileSync(join(pinned, 'package-lock.json'), lock);
    writeFileSync(join(directory, 'package.json'), '{}');
    writeFileSync(join(directory, '.seed-key'), computePinnedSetupKey(pinned));
    writeFileSync(join(packageDirectory, 'index.js'), indexSource);
    writeFileSync(
      join(packageDirectory, 'assets', 'json-schema-faker.js'),
      'module.exports = Object.assign(() => undefined, { option: () => undefined });',
    );
    writeFileSync(
      join(packageDirectory, 'package.json'),
      '{"name":"openapi-to-postmanv2","main":"index.js"}',
    );
    return { directory, pinned };
  }

  it('raises Postman/ConverterMissing when the cache has no marker', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'stainlex-postman-empty-'));
    emptyDirectories.push(empty);
    const adapter = new OpenApiToPostmanCollectionConverter(empty);

    const failure = await adapter.convert(await readDocument()).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PostmanConverterMissingException);
    expect(failure).toMatchObject({ code: 'Postman/ConverterMissing', exitCode: 2 });
    expect((failure as Error).message).toContain('stainlex postman setup');
  });

  it('converts the same document to the same bytes apart from IDs', async () => {
    const converterDirectory = requireSeeded();
    const document = await readDocument();

    const first = await new OpenApiToPostmanCollectionConverter(converterDirectory).convert(
      document,
    );
    const second = await new OpenApiToPostmanCollectionConverter(converterDirectory).convert(
      document,
    );

    expect(withoutIds(first)).toBe(withoutIds(second));
    expect(first.item.length).toBeGreaterThan(0);
    expect(first.info._postman_id).not.toBe(second.info._postman_id);
  });

  it('seeds the faker it requires', async () => {
    const converterDirectory = requireSeeded();
    const faker = createRequire(join(converterDirectory, 'package.json'))(
      postmanConverterFakerModule,
    ) as IConverterFaker;
    const setOption = faker.option.bind(faker);
    const draws: number[] = [];
    vi.spyOn(faker, 'option').mockImplementation((options) => {
      const { random: seededRandom } = options;
      if (seededRandom === undefined) {
        setOption(options);
        return;
      }
      setOption({
        random: () => {
          const draw = seededRandom();
          draws.push(draw);
          return draw;
        },
      });
    });

    await new OpenApiToPostmanCollectionConverter(converterDirectory).convert(await readDocument());

    const expected = new SeededRandom(postmanFakerSeed);
    expect(draws.length).toBeGreaterThan(0);
    expect(draws).toStrictEqual(draws.map(() => expected.nextFloat()));
  });

  it('raises Postman/ConversionFailed for an invalid document', async () => {
    const adapter = new OpenApiToPostmanCollectionConverter(requireSeeded());

    const failure = await adapter
      .convert({ not: 'an openapi document' })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PostmanConversionFailedException);
    expect(failure).toMatchObject({ code: 'Postman/ConversionFailed', exitCode: 1 });
  });

  it('silences the converter console output, then puts the console back', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const adapter = new OpenApiToPostmanCollectionConverter(requireSeeded());

    const failure = await adapter
      .convert({ not: 'an openapi document' })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PostmanConversionFailedException);
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
    globalThis.console.error('after');
    globalThis.console.warn('after');
    expect(consoleError).toHaveBeenCalledWith('after');
    expect(consoleWarn).toHaveBeenCalledWith('after');
  });

  it('puts the console back when the converter throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const installed = writeFakeConverter(
      "exports.convertV2 = () => { console.error('inside'); throw new Error('thrown'); };",
    );

    const failure = await new OpenApiToPostmanCollectionConverter(
      installed.directory,
      installed.pinned,
    )
      .convert({})
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({ message: 'thrown' });
    expect(consoleError).not.toHaveBeenCalled();
    globalThis.console.error('after');
    expect(consoleError).toHaveBeenCalledWith('after');
  });

  it('does not report a converter fault as Postman/ConversionFailed', async () => {
    const installed = writeFakeConverter(
      "exports.convertV2 = (input, options, callback) => callback({ name: 'Error', message: 'boom' });",
    );

    const failure = await new OpenApiToPostmanCollectionConverter(
      installed.directory,
      installed.pinned,
    )
      .convert({})
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(PostmanConversionFailedException);
  });
});
