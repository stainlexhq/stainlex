import type { JsonValue } from '@stainlex/config';

import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';

/**
 * Turns an OpenAPI document into a Postman collection (F49, design §2.4). The one adapter is
 * `OpenApiToPostmanCollectionConverter`; `generate` calls only this port, so a spec replaces the converter with a fake.
 */
export interface ICollectionConverter {
  /**
   * Converts an OpenAPI document into the converter's collection, as it produced it: its random IDs and its item
   * names are still the converter's; stainlex's post-conditions run after.
   *
   * @param document - the parsed OpenAPI document; not modified.
   * @returns the collection, byte-stable apart from its IDs for one document and one converter version.
   * @throws PostmanConverterMissingException (`Postman/ConverterMissing`, exit 2) when the converter is not set up.
   * @throws PostmanConversionFailedException (`Postman/ConversionFailed`, exit 1) when the converter refuses the
   *   document.
   */
  convert(document: JsonValue): Promise<IPostmanCollection>;
}
