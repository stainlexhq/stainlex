import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { postmanCollectionSchemaUrl } from '../constants/postman-identity.constant.js';
import { PostmanEnvironmentNamesCollideException } from '../exceptions/postman-environment-names-collide.exception.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanEnvironment } from '../interfaces/i-postman-environment.js';
import type { IPostmanFolder } from '../interfaces/i-postman-folder.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';
import { PostmanCollectionSchemaService } from './postman-collection-schema.service.js';
import { PostmanIdentityService } from './postman-identity.service.js';

const uuidV5 = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A request item with two saved responses. */
function requestItem(name: string): IPostmanRequestItem {
  return {
    name,
    request: { method: 'GET' },
    response: [{ name: 'ok' }, { name: 'not found' }],
  };
}

/** A collection with a root method, a folder and a nested folder. */
function sampleCollection(): IPostmanCollection {
  const transactions: IPostmanFolder = {
    name: 'transactions',
    item: [requestItem('cards.transactions.list')],
  };
  return {
    info: {
      name: 'Cards API',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [
      requestItem('ping'),
      { name: 'cards', item: [requestItem('cards.retrieve'), transactions] },
    ],
  };
}

const environment: IPostmanEnvironment = {
  name: 'Production (EU)',
  values: [{ key: 'baseUrl', value: 'https://x' }],
};

/** The folder named `name` among a collection's top-level items. */
function folderOf(collection: IPostmanCollection, name: string): IPostmanFolder {
  const found = collection.item.find(
    (item): item is IPostmanFolder => 'item' in item && item.name === name,
  );
  if (found === undefined) {
    throw new Error(`no folder ${name}`);
  }
  return found;
}

describe('PostmanIdentityService (F49, task 1406)', () => {
  const service = new PostmanIdentityService();

  it('derives the same ID from the same method path', () => {
    const first = sampleCollection();
    const second = sampleCollection();
    // A different position and different response bodies must not matter.
    second.item.reverse();
    second.item.push({ name: 'extra', request: { method: 'GET' } });
    service.applyStableIds(first);
    service.applyStableIds(second);
    const idOf = (collection: IPostmanCollection): string | undefined =>
      (folderOf(collection, 'cards').item[0] as IPostmanRequestItem).id;
    expect(idOf(first)).toBe(idOf(second));
    expect(first.info._postman_id).toBe(second.info._postman_id);
  });

  it('gives every item, response and the collection a v5 UUID', () => {
    const collection = sampleCollection();
    service.applyStableIds(collection);
    const ids: Array<string | undefined> = [collection.info._postman_id];
    const walk = (items: IPostmanCollection['item']): void => {
      for (const item of items) {
        ids.push(item.id);
        if ('item' in item) {
          walk(item.item);
        } else {
          ids.push(...(item.response ?? []).map((response) => response.id));
        }
      }
    };
    walk(collection.item);
    expect(ids).toHaveLength(1 + 5 + 3 * 2);
    for (const id of ids) {
      expect(id).toMatch(uuidV5);
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(collection.info.schema).toBe(postmanCollectionSchemaUrl);
  });

  it('matches an independent UUID v5 computation', () => {
    const collection = sampleCollection();
    service.applyStableIds(collection);
    // Pinned: a change here changes every pushed collection's IDs.
    expect(collection.info._postman_id).toBe('b067261d-4bc6-5fe2-82bc-b0a38047f74e');
  });

  it('writes byte-identical collections on two runs', () => {
    const run = (): string => {
      const collection = sampleCollection();
      service.applyStableIds(collection);
      return service
        .toCollectionFiles({ collection, environments: [environment] })
        .map((f) => f.content)
        .join('|');
    };
    expect(run()).toBe(run());
  });

  it('ends each file with one LF', () => {
    const collection = sampleCollection();
    service.applyStableIds(collection);
    const files = service.toCollectionFiles({ collection, environments: [environment] });
    expect(files.map((file) => file.path)).toEqual([
      'cards-api.postman_collection.json',
      'cards-api.production-eu.postman_environment.json',
    ]);
    for (const file of files) {
      expect(file.content.endsWith('}\n')).toBe(true);
      expect(file.content.endsWith('\n\n')).toBe(false);
      expect(file.content).not.toContain('\r');
      expect(file.content).toContain('\n  "');
    }
  });

  it('writes a collection the v2.1 schema accepts, from the recorded cards output', () => {
    const recorded = readFileSync(
      fileURLToPath(new URL('../../test/fixtures/cards.postman_collection.json', import.meta.url)),
      'utf8',
    );
    const collection = new PostmanCollectionSchemaService().requireValidCollection(recorded);
    service.applyStableIds(collection);
    const files = service.toCollectionFiles({ collection, environments: [] });
    expect(files).toHaveLength(1);
    for (const file of files) {
      expect(() =>
        new PostmanCollectionSchemaService().requireValidCollection(file.content),
      ).not.toThrow();
    }
  });

  it('names a file collection or environment when nothing of the name is left', () => {
    const collection: IPostmanCollection = { info: { name: '***', schema: 'x' }, item: [] };
    const files = service.toCollectionFiles({
      collection,
      environments: [{ name: '!!', values: [] }],
    });
    expect(files.map((file) => file.path)).toEqual([
      'collection.postman_collection.json',
      'collection.environment.postman_environment.json',
    ]);
  });

  it('refuses two environments that would write one file (Postman/EnvironmentNamesCollide, exit 2)', () => {
    const collection = sampleCollection();
    const write = (): unknown =>
      service.toCollectionFiles({
        collection,
        environments: [
          { name: 'Production', values: [] },
          { name: 'production!', values: [] },
        ],
      });
    expect(write).toThrow(PostmanEnvironmentNamesCollideException);
    expect(write).toThrow(
      'The environments "Production" and "production!" would both be written to cards-api.production.postman_environment.json.',
    );
  });

  it('refuses an unnamed item instead of keying it by an empty name', () => {
    const collection: IPostmanCollection = {
      info: { name: 'Cards API', schema: 'x' },
      item: [{ request: { method: 'GET' } }],
    };
    expect(() => service.applyStableIds(collection)).toThrow(
      'A Postman collection item has no name to derive its ID from.',
    );
  });
});
