import { fileURLToPath } from 'node:url';

/**
 * The vendored Postman collection v2.1 JSON Schema (JSON Schema draft-04, from postmanlabs/schemas, Apache-2.0; see
 * `schemas/NOTICE`), kept byte for byte as Postman publishes it.
 */
export const postmanCollectionSchemaPath = fileURLToPath(
  new URL('../../schemas/postman-collection-v2.1.json', import.meta.url),
);
