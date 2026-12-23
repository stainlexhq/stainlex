import { describe, expect, it } from 'vitest';

import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { TPostmanItem } from '../interfaces/i-postman-folder.js';
import { OpenApiToPostmanCollectionConverter } from './openapi-to-postman.collection-converter.js';
import { requireSeeded } from './postman-converter.spec-support.js';
import { PostmanRequestMatchService } from './postman-request-match.service.js';

const service = new PostmanRequestMatchService();

/** Lists the keys of every request of a collection. */
function listKeys(items: readonly TPostmanItem[]): string[] {
  return items.flatMap((item) =>
    'item' in item
      ? listKeys(item.item)
      : [typeof item.request === 'string' ? '' : service.toRequestKey(item.request)],
  );
}

const operation = {
  parameters: [],
  responses: { '200': { description: 'ok' } },
};

describe('PostmanRequestMatchService on converter output', () => {
  it('keys partial-segment path parameters as the spec spells them', async () => {
    const document = {
      openapi: '3.0.3',
      info: { title: 'Files', version: '1.0.0' },
      servers: [{ url: 'https://api.example.com' }],
      paths: {
        '/files/{id}.json': {
          get: {
            ...operation,
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          },
        },
        '/v{version}/things': {
          get: {
            ...operation,
            parameters: [
              { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
            ],
          },
        },
      },
    };

    const collection: IPostmanCollection = await new OpenApiToPostmanCollectionConverter(
      requireSeeded(),
    ).convert(document);

    expect(listKeys(collection.item).sort()).toStrictEqual(
      [...service.listSpecKeys(document.paths)].sort(),
    );
  });
});
