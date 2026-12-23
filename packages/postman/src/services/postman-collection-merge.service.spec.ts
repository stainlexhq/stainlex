import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { JsonValue } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanFolder, TPostmanItem } from '../interfaces/i-postman-folder.js';
import type {
  IPostmanRemoteCollection,
  IPostmanRemoteItem,
  IPostmanRemoteRequest,
} from '../interfaces/i-postman-remote-collection.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';
import { postmanRemoteCollectionSchema } from '../schemas/postman-remote-collection.schema.js';
import { PostmanCollectionMergeService } from './postman-collection-merge.service.js';
import { PostmanCollectionSchemaService } from './postman-collection-schema.service.js';
import { PostmanIdentityService } from './postman-identity.service.js';
import { PostmanRequestMatchService } from './postman-request-match.service.js';
import { PostmanRequestMergeService } from './postman-request-merge.service.js';

const validateRemote = new Ajv().compile<IPostmanRemoteCollection>(postmanRemoteCollectionSchema);

/** Reads a recorded fixture's text. */
function readFixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../test/fixtures/${name}`, import.meta.url)),
    'utf8',
  );
}

/** Parses a remote collection as push's client does: through the remote schema. */
function parseRemote(text: string): IPostmanRemoteCollection {
  const remote: unknown = JSON.parse(text);
  if (!validateRemote(remote)) {
    throw new Error(
      `the remote fixture breaks the schema at ${validateRemote.errors?.[0]?.instancePath ?? ''}`,
    );
  }
  return remote;
}

/** The file `generate` wrote: the recorded cards conversion with its stable IDs. */
function readGenerated(): IPostmanCollection {
  const collection = new PostmanCollectionSchemaService().requireValidCollection(
    readFixture('cards.postman_collection.json'),
  );
  new PostmanIdentityService().applyStableIds(collection);
  return collection;
}

/** The generated collection imported once into Postman: Postman's own IDs, `uid`s and timestamps. */
const imported = parseRemote(readFixture('cards.remote-imported.postman_collection.json'));
/**
 * The import after the team's edits in the app: a description, a collection script and variable, `get Card` renamed
 * with a test script and a saved example, a header edited on `delete Card`, and two requests added by hand (one in
 * `cards`, one in a new `team` folder).
 */
const edited = parseRemote(readFixture('cards.remote-edited.postman_collection.json'));

const matchService = new PostmanRequestMatchService();
const service = new PostmanCollectionMergeService(
  matchService,
  new PostmanRequestMergeService(matchService),
);

/** Every request of a generated tree, in order. */
function listRequests(items: readonly TPostmanItem[]): IPostmanRequestItem[] {
  return items.flatMap((item) => ('item' in item ? listRequests(item.item) : [item]));
}

/** Every request of a remote tree, in order. */
function listRemoteRequests(items: readonly IPostmanRemoteItem[]): IPostmanRemoteItem[] {
  return items.flatMap((item) =>
    item.item === undefined ? [item] : listRemoteRequests(item.item),
  );
}

/** The key of a request item. */
function keyOf(item: IPostmanRequestItem | IPostmanRemoteItem): string {
  return typeof item.request === 'string' ? '' : matchService.toRequestKey(item.request ?? {});
}

/** The request of a key in a merged body. */
function requireRequest(body: IPostmanCollection, key: string): IPostmanRequestItem {
  const request = listRequests(body.item).find((item) => keyOf(item) === key);
  if (request === undefined) {
    throw new Error(`no request ${key}`);
  }
  return request;
}

/** The root folder of a name in a merged body. */
function requireFolder(body: IPostmanCollection, name: string): IPostmanFolder | undefined {
  return body.item.find((item): item is IPostmanFolder => 'item' in item && item.name === name);
}

/** One edit made to Postman's copy of a request, which the merge must report. */
interface IRealChange {
  /** The request's name. */
  name: string;
  /** Changes the remote request in place. */
  edit: (request: IPostmanRemoteRequest) => void;
}

/** Reads a petstore collection `generate` wrote, from the repo's goldens or this package's fixtures. */
function readPetstoreFile(url: URL): IPostmanCollection {
  return new PostmanCollectionSchemaService().requireValidCollection(
    readFileSync(fileURLToPath(url), 'utf8'),
  );
}

describe('PostmanCollectionMergeService (F49, design 2 §6)', () => {
  it('reuses the remote ID of every matched request', () => {
    const generated = readGenerated();

    const { body, added } = service.merge(generated, edited, false);

    expect(added).toEqual([]);
    expect(body.info._postman_id).toBe(edited.info._postman_id);
    const remoteByKey = new Map(listRemoteRequests(edited.item).map((item) => [keyOf(item), item]));
    for (const request of listRequests(generated.item)) {
      const merged = requireRequest(body, keyOf(request));
      const remote = remoteByKey.get(keyOf(request));
      expect(merged.id).toBe(remote?.id);
      expect(merged.id).not.toBe(request.id);
      expect(merged.response?.[0]?.id).toBe(remote?.response?.[0]?.id);
    }
    expect(requireFolder(body, 'cards')?.id).toBe(edited.item[0]?.id);
  });

  it('keeps the collection description and scripts the team edited', () => {
    const generated = readGenerated();

    const { body } = service.merge(generated, edited, false);

    expect(body.info.description).toEqual(edited.info.description);
    expect(body.info.name).toBe(generated.info.name);
    expect(body.event).toEqual(edited.event);
    expect(body.variable?.map(({ key }) => key)).toEqual(['baseUrl', 'teamToken']);
  });

  it("keeps a request's scripts and the examples the team saved", () => {
    const remoteGetCard = listRemoteRequests(edited.item).find(
      (item) => keyOf(item) === 'GET /cards/{card_id}',
    );

    const merged = requireRequest(
      service.merge(readGenerated(), edited, false).body,
      'GET /cards/{card_id}',
    );

    expect(merged.event).toEqual(remoteGetCard?.event);
    expect(merged.response?.map(({ name }) => name)).toEqual([
      'The card.',
      'A frozen card, saved by the team',
    ]);
    expect(merged.response?.map(({ id }) => id)).toEqual(
      remoteGetCard?.response?.map(({ id }) => id),
    );
  });

  it('keeps an unknown request and warns', () => {
    const { body, kept, removed, diagnostics } = service.merge(readGenerated(), edited, false);

    expect(kept).toEqual(['Card health (team)', 'Ping (team)']);
    expect(removed).toEqual([]);
    expect(requireFolder(body, 'cards')?.item[1]?.name).toBe('Card health (team)');
    const teamFolder = requireFolder(body, 'team');
    expect(teamFolder?.id).toBe(edited.item[2]?.id);
    expect(teamFolder?.description).toBe('Requests the team keeps by hand.');
    expect(teamFolder?.item.map(({ name }) => name)).toEqual(['Ping (team)']);
    expect(diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Postman/RequestKept', DiagnosticSeverity.warning],
      ['Postman/RequestKept', DiagnosticSeverity.warning],
    ]);
    expect(diagnostics[0]?.message).toContain('"Card health (team)" (GET /cards/health)');
  });

  it('removes it with --prune', () => {
    const { body, kept, removed, diagnostics, isChanged } = service.merge(
      readGenerated(),
      edited,
      true,
    );

    expect(removed).toEqual(['Card health (team)', 'Ping (team)']);
    expect(kept).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(requireFolder(body, 'team')).toBeUndefined();
    expect(listRequests(body.item)).toHaveLength(6);
    expect(isChanged).toBe(true);
  });

  it('matches a request renamed by hand', () => {
    const { body, added, changed, unchangedCount } = service.merge(readGenerated(), edited, false);

    const getCard = requireRequest(body, 'GET /cards/{card_id}');
    expect(getCard.name).toBe('get Card');
    expect(getCard.id).toBe(
      listRemoteRequests(edited.item).find((item) => item.name === 'Fetch one card')?.id,
    );
    expect(added).toEqual([]);
    expect(changed).toEqual(['get Card', 'delete Card']);
    expect(unchangedCount).toBe(4);
  });

  it('reports no change and sends nothing when equal', () => {
    const fromImport = service.merge(readGenerated(), imported, false);
    const edits = service.merge(readGenerated(), edited, false);
    const afterPush = parseRemote(JSON.stringify(edits.body));

    const again = service.merge(readGenerated(), afterPush, false);

    expect(fromImport).toMatchObject({
      isChanged: false,
      added: [],
      changed: [],
      unchangedCount: 6,
    });
    expect(edits.isChanged).toBe(true);
    expect(again).toMatchObject({ isChanged: false, changed: [], unchangedCount: 6 });
    expect(again.kept).toEqual(['Card health (team)', 'Ping (team)']);
  });

  it('ignores the fields the Postman API adds or drops inside a request (fix round 1, I1)', () => {
    const remote = parseRemote(readFixture('cards.remote-imported.postman_collection.json'));
    for (const item of listRemoteRequests(remote.item)) {
      const request = item.request ?? {};
      const header = Array.isArray(request.header)
        ? request.header.map((entry: JsonValue): JsonValue =>
            typeof entry === 'object' && entry !== null && !Array.isArray(entry)
              ? { ...entry, type: 'text' }
              : entry,
          )
        : request.header;
      const { body, ...rest } = request;
      const hasBody = typeof body === 'object' && body !== null && Object.keys(body).length > 0;
      item.request = {
        ...rest,
        header,
        url: { ...request.url, raw: '{{baseUrl}}/rewritten-by-postman' },
        ...(hasBody ? { body: { ...body, options: { raw: { language: 'json' } } } } : {}),
      };
    }
    const local = readGenerated();
    for (const item of listRequests(local.item)) {
      if (typeof item.request !== 'string' && typeof item.request.url === 'object') {
        const { url } = item.request;
        item.request = {
          ...item.request,
          url: { ...url, variable: url.variable ?? [], query: url.query ?? [] },
          body: item.request.body ?? {},
        };
      }
    }

    const outcome = service.merge(local, remote, false);

    expect(outcome).toMatchObject({ isChanged: false, changed: [], added: [], unchangedCount: 6 });
  });

  it("keeps a matched folder's scripts and description, and a change to them is no change (R18, I2)", () => {
    const remote = parseRemote(readFixture('cards.remote-imported.postman_collection.json'));
    const folderScript = { listen: 'test', script: { exec: ['pm.test("folder", () => {});'] } };
    const remoteFolder = remote.item[0];
    if (remoteFolder === undefined) {
      throw new Error('the fixture has no folder');
    }
    remoteFolder.description = 'The team wrote this.';
    remoteFolder.event = [folderScript];

    const outcome = service.merge(readGenerated(), remote, false);

    expect(requireFolder(outcome.body, 'cards')).toMatchObject({
      description: 'The team wrote this.',
      event: [folderScript],
    });
    expect(outcome).toMatchObject({ isChanged: false, changed: [], added: [] });
  });

  it("sends kept requests and folders back without Postman's uid (m8)", () => {
    const { body } = service.merge(readGenerated(), edited, false);

    expect(JSON.stringify(body)).not.toContain('"uid"');
    expect(requireFolder(body, 'team')?.id).toBe(edited.item[2]?.id);
  });

  it('flags a change to the collection settings alone as a collection change (fix round 2)', () => {
    const remote = parseRemote(readFixture('cards.remote-imported.postman_collection.json'));
    // The generated `baseUrl` variable, edited in the app: push sets it back.
    remote.variable = (remote.variable ?? []).map((variable) =>
      variable.key === 'baseUrl' ? { ...variable, value: 'https://edited.example.test' } : variable,
    );

    const unchanged = service.merge(readGenerated(), imported, false);
    const variableChanged = service.merge(readGenerated(), remote, false);

    expect(unchanged).toMatchObject({ isChanged: false, isCollectionChanged: false });
    expect(variableChanged).toMatchObject({
      isChanged: true,
      isCollectionChanged: true,
      added: [],
      changed: [],
      unchangedCount: 6,
    });
  });

  it("ignores the schema URL in the remote's info: the getpostman.com form is no change (final review)", () => {
    const remote = parseRemote(readFixture('cards.remote-imported.postman_collection.json'));
    remote.info.schema = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

    const outcome = service.merge(readGenerated(), remote, false);

    expect(outcome).toMatchObject({ isChanged: false, isCollectionChanged: false });
  });

  it('reads a created collection whose examples lost their IDs as unchanged, and still sees an edited example (e2e round trip)', () => {
    const remote = parseRemote(readFixture('cards.remote-imported.postman_collection.json'));
    const remoteRequests = listRemoteRequests(remote.item);
    for (const item of remoteRequests) {
      item.response = item.response?.map(({ id: _id, ...example }) => example);
    }

    const idsOnly = service.merge(readGenerated(), remote, false);

    expect(idsOnly).toMatchObject({ isChanged: false, changed: [], unchangedCount: 6 });

    const withExamples = remoteRequests.find(({ response }) => (response ?? []).length > 0);
    const [example] = withExamples?.response ?? [];
    if (withExamples === undefined || example === undefined) {
      throw new Error('the fixture has no saved example');
    }
    example.code = 599;

    const edited = service.merge(readGenerated(), remote, false);

    expect(edited.changed).toEqual([withExamples.name]);
  });

  it("reads Postman's normalised copy of a pushed collection as unchanged (task 1416, the real API)", () => {
    // `generate`'s petstore golden, and what the real Postman API's GET answered after it was created from it
    // (recorded 2026-12-18 in task 1416; IDs, UIDs and timestamps replaced). Postman turns descriptions into strings,
    // drops `request.name` and the empties, adds `type: "string"` to auth entries, `url.raw`, null bodies and response
    // times, and writes `schema.getpostman.com`.
    const generated = readPetstoreFile(
      new URL(
        '../../../../test/fixtures/postman/petstore-swagger2/expected/swagger-petstore.postman_collection.json',
        import.meta.url,
      ),
    );
    const realRemote = parseRemote(readFixture('petstore.remote-real.postman_collection.json'));

    const outcome = service.merge(generated, realRemote, false);

    expect(outcome).toMatchObject({
      isChanged: false,
      isCollectionChanged: false,
      added: [],
      changed: [],
      unchangedCount: 18,
    });

    // A change stainlex owns, made to Postman's copy, is still one, each on its own: a header added, an auth value,
    // an auth scheme, a body's content, the request description's text, the method, the path.
    const realChanges: readonly IRealChange[] = [
      {
        name: 'pets.delete',
        edit: (request): void => {
          const headers: readonly JsonValue[] = Array.isArray(request.header) ? request.header : [];
          request.header = [...headers, { key: 'X-Hand', value: '1' }];
        },
      },
      {
        name: 'pets.create',
        edit: (request): void => {
          request.auth = {
            type: 'oauth2',
            oauth2: (request.auth?.oauth2 ?? []).map((entry) =>
              entry.key === 'scope' ? { ...entry, value: 'read:pets' } : entry,
            ),
          };
        },
      },
      {
        name: 'users.login',
        edit: (request): void => {
          request.auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{other}}' }] };
        },
      },
      {
        name: 'pets.update',
        edit: (request): void => {
          request.body = { mode: 'raw', raw: '{"edited": true}' };
        },
      },
      {
        name: 'pets.retrieve',
        edit: (request): void => {
          request.description = 'Edited in Postman.';
        },
      },
      {
        name: 'store.delete_order',
        edit: (request): void => {
          request.method = 'POST';
        },
      },
      {
        name: 'users.retrieve',
        edit: (request): void => {
          request.url = { ...request.url, path: ['user', 'renamed'] };
        },
      },
    ];
    for (const { name, edit } of realChanges) {
      const editedRemote = parseRemote(readFixture('petstore.remote-real.postman_collection.json'));
      const target = listRemoteRequests(editedRemote.item).find((item) => item.name === name);
      if (target?.request === undefined) {
        throw new Error(`no remote request ${name}`);
      }
      edit(target.request);

      const edited = service.merge(generated, editedRemote, false);

      expect(edited.isChanged, name).toBe(true);
      expect(edited.changed.length + edited.added.length, name).toBeGreaterThan(0);
      if (edited.added.length === 0) {
        expect(edited.changed, name).toEqual([name]);
      }
    }
  });

  it('reports a changed request description against the real copy after a push (task 1416 re-run)', () => {
    // The summary of `getPetById` edited in the spec and regenerated, against what the real Postman API's GET answered
    // after the previous push (recorded 2026-12-18; IDs, UIDs and timestamps replaced). Before the fix the change
    // read as "already up to date": the request's own `description` was not compared.
    const regenerated = readPetstoreFile(
      new URL('../../test/fixtures/petstore.proof-edit.postman_collection.json', import.meta.url),
    );
    const afterPut = parseRemote(readFixture('petstore.remote-after-put.postman_collection.json'));

    const outcome = service.merge(regenerated, afterPut, false);

    expect(outcome).toMatchObject({
      isChanged: true,
      isCollectionChanged: false,
      added: [],
      changed: ['pets.retrieve'],
      unchangedCount: 17,
    });
  });
});
