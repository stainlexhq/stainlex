/**
 * The UUID version 5 namespace of every ID `generate` writes into a Postman collection (design §3.5, PC-7).
 *
 * @remarks
 * Fixed for good: changing it changes every ID of every collection already pushed to Postman, which makes the next
 * `push` look like a wholesale delete-and-create. It was generated once and is not derived from anything.
 */
export const postmanIdNamespace = 'e1b6a8c1-35d0-4cca-98ee-47faf8404973';

/** The collection schema URL `info.schema` carries, the value Postman's create and replace endpoints document. */
export const postmanCollectionSchemaUrl =
  'https://schema.postman.com/json/collection/v2.1.0/collection.json';

/** The suffix of a collection file's name. */
export const postmanCollectionFileSuffix = '.postman_collection.json';

/** The suffix of an environment file's name. */
export const postmanEnvironmentFileSuffix = '.postman_environment.json';
