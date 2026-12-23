import { createRequire } from 'node:module';
import { join } from 'node:path';

import type { JsonValue } from '@stainlex/config';

import {
  postmanConverterFakerModule,
  postmanConverterOptions,
  postmanFakerSeed,
} from '../constants/postman-converter.constant.js';
import {
  pinnedConverterDirectory,
  postmanConverterPackageName,
} from '../constants/postman-converter-setup.constant.js';
import { PostmanConversionFailedException } from '../exceptions/postman-conversion-failed.exception.js';
import { PostmanConverterMissingException } from '../exceptions/postman-converter-missing.exception.js';
import type {
  IConverterError,
  IConverterFaker,
  ILoadedConverter,
  IConverterModule,
  IConverterResult,
} from '../interfaces/i-converter-module.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { ICollectionConverter } from '../ports/collection-converter.port.js';
import { computePinnedSetupKey, readSetupMarker } from './postman-converter-marker.function.js';
import { SeededRandom } from './seeded.random.js';

/**
 * The names the converter gives an error caused by the document (`generateError`, lib/common/generateValidationError.js):
 * any other name is a fault in the converter.
 */
const documentFaultErrorNames: readonly string[] = ['UserError', 'ParseError'];

/**
 * Conversions run one at a time: the faker's options are process-wide state shared by every adapter that loaded the same
 * converter, so the queue is module state too.
 */
let queue: Promise<void> = Promise.resolve();

/** Whether a loaded package is the converter stainlex calls. */
function isConverterModule(value: unknown): value is IConverterModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    'convertV2' in value &&
    typeof value.convertV2 === 'function'
  );
}

/** Whether a loaded module is the faker stainlex seeds. */
function isConverterFaker(value: unknown): value is IConverterFaker {
  return typeof value === 'function' && 'option' in value && typeof value.option === 'function';
}

/** The console methods the converter writes through, silenced while it runs. */
const silencedConsoleMethods = ['log', 'info', 'warn', 'error', 'debug'] as const;

/**
 * Swaps the console's methods for no-ops.
 *
 * @returns puts the original methods back as they were: an own method restored, an inherited one uncovered again.
 */
function silenceConsole(): () => void {
  const sink = globalThis.console;
  const originals = silencedConsoleMethods.map(
    (name) => [name, Object.getOwnPropertyDescriptor(sink, name)] as const,
  );
  for (const name of silencedConsoleMethods) {
    sink[name] = (): undefined => undefined;
  }
  return () => {
    for (const [name, original] of originals) {
      if (original === undefined) {
        Reflect.deleteProperty(sink, name);
      } else {
        Object.defineProperty(sink, name, original);
      }
    }
  };
}

/**
 * The error a converter callback error becomes.
 *
 * @param error - what the converter handed its callback.
 * @returns `Postman/ConversionFailed` for a document fault; any other is an internal fault, with the converter's error
 *   as its cause.
 */
function toConversionError(error: IConverterError): Error {
  return documentFaultErrorNames.includes(error.name)
    ? new PostmanConversionFailedException(error.message)
    : new Error(error.message, { cause: error });
}

/**
 * Converts OpenAPI to a Postman collection with `openapi-to-postmanv2`, loaded from the stainlex cache (F49, design
 * §2.4, D161): never bundled, never a dependency.
 *
 * @remarks
 * - The directory is trusted only when its marker holds the pinned lock's SHA-256, checked as setup checks it; the
 *   package is loaded once, with `createRequire`, from that directory. A directory with no matching marker, or one whose
 *   package cannot be loaded, is `Postman/ConverterMissing`.
 * - The converter's faker seeds from `Math.random` unless told otherwise, and its options are process-wide: each call
 *   sets its `random` to a fresh {@link SeededRandom} first, and conversions run one at a time across every adapter in
 *   the process (a module-level queue), so the seed is never shared by two conversions in flight. At the pinned 6.4.6 the
 *   seed and the conversion also run in one synchronous block.
 * - The converter's own console output is silenced while it runs (see `runConverter`).
 * - A document the converter refuses (`result: false`, or an error it names `UserError` or `ParseError`, as for a
 *   document that is not OpenAPI) is `Postman/ConversionFailed`; any other error, and a throw, is an internal fault,
 *   passed on with the converter's error as its cause.
 */
export class OpenApiToPostmanCollectionConverter implements ICollectionConverter {
  private loaded: Promise<ILoadedConverter> | null = null;

  /**
   * @param converterDirectory - the directory `stainlex postman setup` installed into.
   * @param pinnedDirectory - the directory holding the pinned lock the marker must match; the pinned one unless a spec
   *   passes its own.
   */
  constructor(
    private readonly converterDirectory: string,
    private readonly pinnedDirectory: string = pinnedConverterDirectory,
  ) {}

  /** @inheritdoc */
  convert(document: JsonValue): Promise<IPostmanCollection> {
    const conversion = queue.then(() => this.convertSeeded(document));
    queue = conversion.then(
      () => undefined,
      () => undefined,
    );
    return conversion;
  }

  /**
   * Seeds the faker, then converts.
   *
   * @param document - the OpenAPI document.
   * @returns the collection the converter produced.
   * @throws PostmanConverterMissingException when the converter is not usable.
   * @throws PostmanConversionFailedException when the converter refuses the document.
   */
  private async convertSeeded(document: JsonValue): Promise<IPostmanCollection> {
    const { converter, faker } = await this.load();
    const random = new SeededRandom(postmanFakerSeed);
    faker.option({ random: () => random.nextFloat() });
    const result = await this.runConverter(converter, document);
    const [collection] = result.output ?? [];
    if (!result.result || collection === undefined) {
      throw new PostmanConversionFailedException(result.reason ?? 'no reason given');
    }
    return collection.data;
  }

  /**
   * Calls `convertV2` with the console silenced, and wraps its callback in a promise.
   *
   * @param converter - the loaded converter.
   * @param document - the OpenAPI document; the converter is given a copy.
   * @returns what the callback was handed on success or refusal.
   * @throws PostmanConversionFailedException for an error the converter names a document fault.
   * @remarks
   * The converter writes to the console itself: `console.error` on a refused document and on each request it drops,
   * `console.warn` on unresolved references. That output is not stainlex's: it would bypass the reporter, break
   * `--format json` on stdout and repeat what `Postman/ConversionFailed` already says. The console methods are swapped
   * for no-ops from the call until the callback runs, and are put back again when the call returns or throws, so a
   * converter that never calls back cannot leave the console silenced; restoring twice is harmless. At the pinned 6.4.6
   * the callback runs inside the call.
   */
  private runConverter(
    converter: IConverterModule,
    document: JsonValue,
  ): Promise<IConverterResult> {
    const restoreConsole = silenceConsole();
    return new Promise<IConverterResult>((resolve, reject) => {
      try {
        converter.convertV2(
          { type: 'json', data: structuredClone(document) },
          postmanConverterOptions,
          (error, converted) => {
            restoreConsole();
            if (error !== null) {
              reject(toConversionError(error));
              return;
            }
            if (converted === undefined) {
              reject(new Error('the converter returned neither an error nor a result'));
              return;
            }
            resolve(converted);
          },
        );
      } finally {
        restoreConsole();
      }
    });
  }

  /**
   * Loads the converter and its faker once, after checking the marker.
   *
   * @returns both, from the converter directory.
   * @throws PostmanConverterMissingException when the marker does not match, or the package cannot be loaded.
   */
  private load(): Promise<ILoadedConverter> {
    this.loaded ??= this.loadChecked().catch((error: unknown) => {
      this.loaded = null;
      throw error;
    });
    return this.loaded;
  }

  /**
   * Checks the marker, then requires the package and its faker.
   *
   * @returns both, from the converter directory.
   * @throws PostmanConverterMissingException when the marker does not match, or the package cannot be loaded.
   */
  private async loadChecked(): Promise<ILoadedConverter> {
    const { converterDirectory } = this;
    const marker = await readSetupMarker(converterDirectory);
    if (marker !== computePinnedSetupKey(this.pinnedDirectory)) {
      throw new PostmanConverterMissingException(
        converterDirectory,
        'the converter directory has no marker for the pinned version.',
      );
    }
    const requireFromCache = createRequire(join(converterDirectory, 'package.json'));
    try {
      const converter: unknown = requireFromCache(postmanConverterPackageName);
      const faker: unknown = requireFromCache(postmanConverterFakerModule);
      if (isConverterModule(converter) && isConverterFaker(faker)) {
        return { converter, faker };
      }
    } catch {
      // Falls through to the same diagnostic: a partial `node_modules` is a converter to install again.
    }
    throw new PostmanConverterMissingException(
      converterDirectory,
      `${postmanConverterPackageName} is marked installed but cannot be loaded.`,
    );
  }
}
