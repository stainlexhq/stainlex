import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { HttpMethod } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanMethodEntry } from '../interfaces/i-postman-method-entry.js';
import type { IPostmanRequest } from '../interfaces/i-postman-request.js';
import { aMethod } from './postman-method.spec-support.js';
import { PostmanRequestMatchService } from './postman-request-match.service.js';

const cards = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../test/fixtures/cards.postman_collection.json', import.meta.url)),
    'utf8',
  ),
) as IPostmanCollection;

const service = new PostmanRequestMatchService();

/** A converter request. */
function aRequest(
  method: string,
  path: string[],
  host: string[] = ['{{baseUrl}}'],
): IPostmanRequest {
  return { method, url: { host, path } };
}

/** A method entry keyed as the index keys it. */
function anEntry(methodPath: string, httpMethod: HttpMethod, path: string): IPostmanMethodEntry {
  const method = aMethod(methodPath, { httpMethod, path });
  return { methodPath, method, key: service.toMethodKey(method), folderPath: [] };
}

describe('PostmanRequestMatchService', () => {
  it('keys GET and DELETE on one path apart', () => {
    expect(service.toRequestKey(aRequest('GET', ['cards', ':card_id']))).not.toBe(
      service.toRequestKey(aRequest('DELETE', ['cards', ':card_id'])),
    );
  });

  it('matches :card_id to {card_id}', () => {
    const request = aRequest('GET', ['cards', ':card_id']);

    expect(service.toRequestKey(request)).toBe('GET /cards/{card_id}');
    expect(service.toRequestKey(request)).toBe(
      service.toMethodKey(
        aMethod('retrieve', { httpMethod: HttpMethod.get, path: '/cards/{card_id}' }),
      ),
    );
  });

  it('matches names holding - and .', () => {
    for (const name of ['card-id', 'card.id']) {
      expect(service.toRequestKey(aRequest('GET', ['cards', `:${name}`]))).toBe(
        `GET /cards/{${name}}`,
      );
    }
  });

  it("ignores an operation's own server when keying", () => {
    expect(service.toRequestKey(aRequest('GET', ['cards'], ['{{cardsBaseUrl}}']))).toBe(
      service.toRequestKey(aRequest('GET', ['cards'])),
    );
  });

  it('pairs the cards collection, an alias under the first method', () => {
    const entries = [
      anEntry('cards.list', HttpMethod.get, '/cards'),
      anEntry('cards.create', HttpMethod.post, '/cards'),
      anEntry('cards.retrieve', HttpMethod.get, '/cards/{card_id}'),
      anEntry('cards.get', HttpMethod.get, '/cards/{card_id}'),
      anEntry('cards.delete', HttpMethod.delete, '/cards/{card_id}'),
      anEntry('cards.freeze', HttpMethod.post, '/cards/{card_id}/freeze'),
      anEntry('accounts.cards.list', HttpMethod.get, '/accounts/{account_id}/cards'),
    ];

    const result = service.pairRequests(cards, entries, {
      boundKeys: new Set(entries.map(({ key }) => key)),
      specKeys: new Set(entries.map(({ key }) => key)),
    });

    expect(result.pairings.map(({ entries: owned }) => owned[0]?.methodPath)).toStrictEqual([
      'cards.list',
      'cards.create',
      'cards.retrieve',
      'cards.delete',
      'cards.freeze',
      'accounts.cards.list',
    ]);
    expect(result.pairings[2]?.entries.map(({ methodPath }) => methodPath)).toStrictEqual([
      'cards.retrieve',
      'cards.get',
    ]);
    expect(result.unmatchedRequests).toStrictEqual([]);
    expect(result.unconvertedMethods).toStrictEqual([]);
    expect(result.diagnostics).toStrictEqual([]);
  });

  it('gives a hidden method request no diagnostic', () => {
    const list = anEntry('cards.list', HttpMethod.get, '/cards');
    const hidden = anEntry('cards.hidden', HttpMethod.post, '/cards');

    const result = service.pairRequests(cards, [list], {
      boundKeys: new Set([list.key, hidden.key]),
      specKeys: new Set(),
    });

    expect(result.unmatchedRequests.map(({ name }) => name)).not.toContain('create Card');
    expect(result.diagnostics.map(({ message }) => message).join('\n')).not.toContain(
      'POST /cards ',
    );
  });

  it('counts an unbound spec endpoint with no diagnostic', () => {
    const list = anEntry('cards.list', HttpMethod.get, '/cards');
    const specKeys = service.listSpecKeys({
      '/cards': { get: {}, post: {} },
      '/cards/{card_id}': { get: {}, delete: {}, parameters: [] },
      '/cards/{card_id}/freeze': { post: {} },
      '/accounts/{account_id}/cards': { get: {} },
    });

    const result = service.pairRequests(cards, [list], {
      boundKeys: new Set([list.key]),
      specKeys,
    });

    expect(result.requestsNotInSdk).toBe(5);
    expect(result.diagnostics).toStrictEqual([]);
  });

  it('warns on a converter request that matches no method', () => {
    const list = anEntry('cards.list', HttpMethod.get, '/cards');

    const result = service.pairRequests(cards, [list], {
      boundKeys: new Set([list.key]),
      specKeys: new Set([list.key]),
    });

    expect(result.unmatchedRequests).toHaveLength(5);
    expect(result.requestsNotInSdk).toBe(0);
    expect(result.diagnostics[0]).toMatchObject({
      code: 'Postman/RequestUnmatched',
      severity: 'warning',
    });
    expect(result.diagnostics[0]?.message).toContain('POST /cards');
  });

  it('warns on a kept method with no converter request', () => {
    const ghost = anEntry('cards.ghost', HttpMethod.get, '/ghost');

    const result = service.pairRequests(cards, [ghost], {
      boundKeys: new Set([ghost.key]),
      specKeys: new Set(),
    });

    expect(result.unconvertedMethods.map(({ methodPath }) => methodPath)).toStrictEqual([
      'cards.ghost',
    ]);
    expect(result.diagnostics.at(-1)).toMatchObject({
      code: 'Postman/MethodNotConverted',
      severity: 'warning',
    });
  });

  it('keys a trailing slash the same for text and parts, and a missing verb as GET', () => {
    expect(service.toRequestKey({ method: 'GET', url: '{{baseUrl}}/cards/' })).toBe('GET /cards/');
    expect(service.toRequestKey(aRequest('GET', ['cards', '']))).toBe('GET /cards/');
    expect(service.toRequestKey({ url: { path: ['cards'] } })).toBe('GET /cards');
  });
});
