import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanFolder, TPostmanItem } from '../interfaces/i-postman-folder.js';
import type { IPostmanMethodEntry } from '../interfaces/i-postman-method-entry.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';
import type { IPostmanRequestPairing } from '../interfaces/i-postman-request-pairing.js';
import { PostmanCollectionAssemblerService } from './postman-collection-assembler.service.js';
import { PostmanCollectionSchemaService } from './postman-collection-schema.service.js';

/** The converter's 6.4.6 output for the cards spec, recorded once: six requests, no network, no converter. */
const recordedCardsText = readFileSync(
  fileURLToPath(new URL('../../test/fixtures/cards.postman_collection.json', import.meta.url)),
  'utf8',
);
const schemaService = new PostmanCollectionSchemaService();
const recordedCards = schemaService.requireValidCollection(recordedCardsText);

const acme = await loadAcmeFixture();
const [acmeResource] = acme.model.resources;
const acmeMethod = acmeResource?.methods[0];
if (acmeResource === undefined || acmeMethod === undefined) {
  throw new Error('the acme fixture lost its first resource');
}
const resourceTemplate: IResourceModel = acmeResource;
const methodTemplate: IMethodModel = acmeMethod;

const service = new PostmanCollectionAssemblerService();

/** A resource on the acme template; only the tree and the description matter to the assembler. */
function aResource(
  name: string,
  subresources: readonly IResourceModel[] = [],
  description: string | null = null,
): IResourceModel {
  return { ...resourceTemplate, name, description, methods: [], subresources };
}

/**
 * The cards SDK of `test/fixtures/monitor/cards/stainless.yml`, plus an empty `webhooks` resource: `cards` with its
 * methods, `accounts` holding only the sub-resource `cards`.
 */
const cardsModel: ISdkModel = {
  ...acme.model,
  resources: [
    aResource('cards', [], 'Payment cards.'),
    aResource('webhooks'),
    aResource('accounts', [aResource('cards')]),
  ],
};

/** An entry for a method at the given dotted path; the folders are every name but the last. */
function anEntry(methodPath: string, description: string | null = null): IPostmanMethodEntry {
  const names = methodPath.split('.');
  return {
    methodPath,
    method: { ...methodTemplate, name: names.at(-1) ?? '', description },
    key: methodPath,
    folderPath: names.slice(0, -1),
  };
}

/** Lists every request item of a collection, depth first. */
function listRequests(items: readonly TPostmanItem[]): IPostmanRequestItem[] {
  return items.flatMap((item) => ('item' in item ? listRequests(item.item) : [item]));
}

/** The recorded request the converter named `name`. */
function recordedRequest(name: string): IPostmanRequestItem {
  const request = listRequests(recordedCards.item).find((item) => item.name === name);
  if (request === undefined) {
    throw new Error(`the recorded cards collection has no request ${name}`);
  }
  return request;
}

/** Pairs a recorded request with methods, the first owning it. */
function aPairing(name: string, ...entries: IPostmanMethodEntry[]): IPostmanRequestPairing {
  return { request: recordedRequest(name), entries };
}

/** The pairings the cards SDK gives: four configured endpoints, in walk order; `delete` and `freeze` are not in it. */
const cardsPairings: readonly IPostmanRequestPairing[] = [
  aPairing('get Card', anEntry('cards.retrieve', 'Reads one card.')),
  aPairing('list Cards', anEntry('cards.list')),
  aPairing('create Card', anEntry('cards.create')),
  aPairing('list Account Cards', anEntry('accounts.cards.list')),
];

/** A folder's name with its children's: a folder as `[name, children]`, a request as its name. */
type TShape = string | [string, TShape[]];

/** Reduces items to their names and nesting. */
function toShape(items: readonly TPostmanItem[]): TShape[] {
  return items.map((item) =>
    'item' in item ? [item.name ?? '', toShape(item.item)] : (item.name ?? ''),
  );
}

/** The folder at the root with the given name. */
function rootFolder(collection: IPostmanCollection, name: string): IPostmanFolder | undefined {
  return collection.item.find(
    (item): item is IPostmanFolder => 'item' in item && item.name === name,
  );
}

describe('PostmanCollectionAssemblerService (F49, task 1405)', () => {
  it('puts each request in its resource folder, nested', () => {
    const { collection, folderCount } = service.assemble(recordedCards, cardsPairings, cardsModel);

    expect(toShape(collection.item)).toStrictEqual([
      ['cards', ['cards.retrieve', 'cards.list', 'cards.create']],
      ['accounts', [['cards', ['accounts.cards.list']]]],
    ]);
    expect(folderCount).toBe(3);
    expect(rootFolder(collection, 'cards')?.description).toBe('Payment cards.');
    expect(rootFolder(collection, 'accounts')).not.toHaveProperty('description');
    expect(collection.info).toStrictEqual(recordedCards.info);
    expect(collection.variable).toStrictEqual(recordedCards.variable);
    expect(() => schemaService.requireValidCollection(JSON.stringify(collection))).not.toThrow();
  });

  it('names each request by its dotted path', () => {
    const { collection, requestCount } = service.assemble(recordedCards, cardsPairings, cardsModel);
    const [retrieve, list] = listRequests(collection.item);

    expect(listRequests(collection.item).map(({ name }) => name)).toStrictEqual([
      'cards.retrieve',
      'cards.list',
      'cards.create',
      'accounts.cards.list',
    ]);
    expect(requestCount).toBe(4);
    expect(typeof retrieve?.request === 'string' ? null : retrieve?.request.description).toBe(
      'get Card\n\nReads one card.',
    );
    expect(typeof list?.request === 'string' ? null : list?.request.description).toBe('list Cards');
  });

  it("keeps the converter's URL, headers, body and responses unchanged", () => {
    const { collection } = service.assemble(recordedCards, cardsPairings, cardsModel);

    for (const [index, assembled] of listRequests(collection.item).entries()) {
      const converted = cardsPairings[index]?.request;
      const { description: _assembledDescription, ...assembledRequest } =
        typeof assembled.request === 'string' ? { description: null } : assembled.request;
      const { description: _convertedDescription, ...convertedRequest } =
        typeof converted?.request === 'string' ? { description: null } : (converted?.request ?? {});

      expect(assembledRequest).toStrictEqual(convertedRequest);
      expect(assembled.response).toStrictEqual(converted?.response);
      expect(assembled.event).toStrictEqual(converted?.event);
      expect(assembled.id).toBe(converted?.id);
    }
    expect(JSON.parse(recordedCardsText)).toStrictEqual(recordedCards);
  });

  it('owns one endpoint by the first method and names the alias', () => {
    const pairings = [
      aPairing(
        'get Card',
        anEntry('cards.retrieve'),
        anEntry('cards.get'),
        anEntry('accounts.cards.retrieve'),
      ),
    ];

    const { collection, requestCount } = service.assemble(recordedCards, pairings, cardsModel);
    const requests = listRequests(collection.item);

    expect(toShape(collection.item)).toStrictEqual([['cards', ['cards.retrieve']]]);
    expect(requestCount).toBe(1);
    expect(typeof requests[0]?.request === 'string' ? null : requests[0]?.request.description).toBe(
      'get Card\n\nAlso called as `cards.get`, `accounts.cards.retrieve`.',
    );
  });

  it('writes no folder for a resource with no request', () => {
    const pairings = [aPairing('list Cards', anEntry('cards.list'))];

    const { collection, folderCount } = service.assemble(recordedCards, pairings, cardsModel);

    expect(toShape(collection.item)).toStrictEqual([['cards', ['cards.list']]]);
    expect(folderCount).toBe(1);
  });

  it('lists a client method at the root, after the folders', () => {
    const pairings = [...cardsPairings, aPairing('delete Card', anEntry('delete_card'))];

    const { collection } = service.assemble(recordedCards, pairings, cardsModel);

    expect(toShape(collection.item).at(-1)).toBe('delete_card');
  });

  it('throws when a pairing names a folder no resource has, rather than dropping its request', () => {
    const pairings: IPostmanRequestPairing[] = [
      { request: recordedRequest('list Cards'), entries: [anEntry('loans.list')] },
    ];

    expect(() => service.assemble(recordedCards, pairings, cardsModel)).toThrow(
      'The Postman collection places 0 requests for 1 pairings.',
    );
  });
});
