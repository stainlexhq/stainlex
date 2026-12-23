import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import type { IPostmanRemoteCollection } from '../interfaces/i-postman-remote-collection.js';
import { postmanRemoteCollectionSchema } from './postman-remote-collection.schema.js';

describe('postmanRemoteCollectionSchema (F49, task 1402)', () => {
  const validate = new Ajv().compile<IPostmanRemoteCollection>(postmanRemoteCollectionSchema);

  it('accepts a remote collection, nested folders and extra fields included', () => {
    const remote = {
      info: {
        _postman_id: 'c1',
        uid: '1-c1',
        name: 'API',
        updatedAt: '2026-12-17T00:00:00Z',
        x: 1,
      },
      item: [
        {
          id: 'f1',
          name: 'cards',
          item: [{ id: 'r1', request: { method: 'GET', url: { path: ['cards'] } }, event: [] }],
        },
      ],
      variable: [{ key: 'baseUrl' }],
    };

    expect(validate(remote)).toBe(true);
  });

  it('refuses an item with no id, at any depth', () => {
    const remote = {
      info: { _postman_id: 'c1', name: 'API' },
      item: [{ id: 'f1', item: [{ name: 'orphan' }] }],
    };

    expect(validate(remote)).toBe(false);
    expect(validate.errors?.[0]?.instancePath).toBe('/item/0/item/0');
  });

  it('checks the fields the merge reads: variable keys, response names, the auth shape (fix round 1, m3)', () => {
    const remoteWith = (item: object): object => ({
      info: { _postman_id: 'c1', name: 'API' },
      item: [{ id: 'r1', request: { method: 'GET' }, ...item }],
    });

    expect(validate(remoteWith({ auth: null, response: [{ id: 'e1', name: 'ok' }] }))).toBe(true);
    expect(validate(remoteWith({ auth: { type: 'bearer', bearer: [{ key: 'token' }] } }))).toBe(
      true,
    );
    expect(validate(remoteWith({ auth: { type: 'jwt', jwt: [{ key: 'secret' }] } }))).toBe(true);
    expect(validate(remoteWith({ auth: { type: 7 } }))).toBe(false);
    expect(validate(remoteWith({ auth: { type: 'bearer', bearer: 'token' } }))).toBe(false);
    expect(validate(remoteWith({ auth: { bearer: [] } }))).toBe(false);
    expect(validate(remoteWith({ response: [{ name: 3 }] }))).toBe(false);
    expect(validate(remoteWith({ variable: [{ key: 1 }] }))).toBe(false);
    expect(validate(remoteWith({ request: 'https://api.example.test/cards' }))).toBe(false);
  });
});
