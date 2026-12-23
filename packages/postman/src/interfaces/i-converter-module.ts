import type { JsonValue } from '@stainlex/config';

import type { IPostmanCollection } from './i-postman-collection.js';

/** What `convertV2` is given as the document: a parsed JSON value (`SpecificationInput` in the converter's types). */
export interface IConverterSpecificationInput {
  /** `json`: `data` is a parsed document, not text or a file. */
  type: 'json';
  /** The OpenAPI document. */
  data: JsonValue;
}

/**
 * The options stainlex passes to `convertV2` (the converter's `Options`, design §1.2). Only the members stainlex fixes
 * are declared.
 */
export interface IConverterOptions {
  /** How folders are formed. */
  folderStrategy: 'Paths' | 'Tags';
  /** Where a request's name comes from. */
  requestNameSource: 'URL' | 'Fallback';
  /** Whether parameters and bodies come from the schema's types or its examples. */
  parametersResolution: 'Example' | 'Schema';
  /** Whether schemas are faked at all. */
  schemaFaker: boolean;
  /** Whether saved examples carry auth placeholders. */
  includeAuthInfoInExample: boolean;
  /** Whether every request inherits the collection's auth. */
  alwaysInheritAuthentication: boolean;
  /** Whether optional parameters are present and enabled. */
  enableOptionalParameters: boolean;
  /** Whether deprecated operations are kept. */
  includeDeprecated: boolean;
  /** Whether webhooks become requests. */
  includeWebhooks: boolean;
}

/** One output of a conversion: the collection, typed from stainlex's v2.1 model (the converter types it `object`). */
export interface IConverterOutput {
  /** `collection`. */
  type: string;
  /** The collection. */
  data: IPostmanCollection;
}

/** What `convertV2` hands its callback on success or refusal (the converter's `CollectionResult`). */
export interface IConverterResult {
  /** `false` when the converter refused the document. */
  result: boolean;
  /** Why it refused, when `result` is `false`. */
  reason?: string;
  /** The collection, when `result` is `true`. */
  output?: IConverterOutput[];
}

/** What `convertV2` hands its callback as an error (the converter's `Callback` error). */
export interface IConverterError {
  /** `UserError` or `ParseError` for a fault in the document; `Error` (or another) for a fault in the converter. */
  name: string;
  /** What went wrong. */
  message: string;
}

/** The callback `convertV2` ends with. */
export type TConverterCallback = (error: IConverterError | null, result?: IConverterResult) => void;

/** The member of `openapi-to-postmanv2` stainlex calls (its `dist/index.d.ts`). */
export interface IConverterModule {
  /** Converts an OpenAPI document into a Postman collection. */
  convertV2(
    input: IConverterSpecificationInput,
    options: IConverterOptions,
    callback: TConverterCallback,
  ): void;
}

/** The member of the converter's vendored json-schema-faker stainlex calls (`assets/json-schema-faker.js`). */
export interface IConverterFaker {
  /**
   * Sets faker options, which are process-wide.
   *
   * @param options - the options to set; stainlex sets only `random`.
   */
  option(options: IConverterFakerOptions): void;
}

/** The faker options stainlex sets; the converter sets others through the same method. */
export interface IConverterFakerOptions {
  /** The random source, a function returning a number in `[0, 1)`; the faker's default is `Math.random`. */
  random?: () => number;
}

/** The converter and the faker it requires, loaded from one directory. */
export interface ILoadedConverter {
  /** The converter, with the member stainlex calls. */
  converter: IConverterModule;
  /** The converter's faker, whose `random` stainlex seeds. */
  faker: IConverterFaker;
}
