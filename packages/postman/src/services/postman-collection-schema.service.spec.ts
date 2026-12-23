import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PostmanCollectionFileInvalidException } from '../exceptions/postman-collection-file-invalid.exception.js';
import { PostmanCollectionSchemaService } from './postman-collection-schema.service.js';

/** The converter's 6.4.6 output for the cards fixture spec, recorded once; no network, no converter. */
const recordedCardsCollection = readFileSync(
  fileURLToPath(new URL('../../test/fixtures/cards.postman_collection.json', import.meta.url)),
  'utf8',
);

/** Runs the check and returns the exception it raised, failing when it raised none. */
function captureFailure(text: string): PostmanCollectionFileInvalidException {
  try {
    new PostmanCollectionSchemaService().requireValidCollection(text);
  } catch (error) {
    if (error instanceof PostmanCollectionFileInvalidException) {
      return error;
    }
    throw error;
  }
  throw new Error('requireValidCollection accepted an invalid collection');
}

describe('PostmanCollectionSchemaService (F49, task 1402)', () => {
  it('accepts a recorded converter output for cards', () => {
    const collection = new PostmanCollectionSchemaService().requireValidCollection(
      recordedCardsCollection,
    );

    expect(collection.info.name).toBe('Monitor Cards API');
    expect(collection.item.length).toBeGreaterThan(0);
  });

  it('refuses a collection with no info', () => {
    const failure = captureFailure(JSON.stringify({ item: [] }));

    expect(failure.code).toBe('Postman/CollectionFileInvalid');
    expect(failure.exitCode).toBe(1);
    expect(failure.message).toContain("must have required property 'info'");
  });

  it('names the first error by its JSON pointer, never its value', () => {
    const secret = 'pm-secret-value-9f3a';
    const failure = captureFailure(
      JSON.stringify({
        info: { name: secret, schema: 123 },
        item: [],
      }),
    );

    expect(failure.pointer).toBe('/info/schema');
    expect(failure.message).toContain('/info/schema');
    expect(failure.message).not.toContain(secret);
    expect(failure.message).not.toContain('123');
  });

  it('refuses text that is not JSON without quoting it', () => {
    const failure = captureFailure('{ "info": pm-secret-value-9f3a');

    expect(failure.pointer).toBe('');
    expect(failure.message).not.toContain('pm-secret-value-9f3a');
  });
});
