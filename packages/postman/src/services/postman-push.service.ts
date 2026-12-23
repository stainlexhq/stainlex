import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { IHttpRequester, ITimer } from '@stainlex/monitor';

import { postmanApiMaxCollectionBytes } from '../constants/postman-api.constant.js';
import { postmanCollectionFileSuffix } from '../constants/postman-identity.constant.js';
import { PostmanApiKeyMissingException } from '../exceptions/postman-api-key-missing.exception.js';
import { PostmanCollectionFileAmbiguousException } from '../exceptions/postman-collection-file-ambiguous.exception.js';
import { PostmanCollectionFileInvalidException } from '../exceptions/postman-collection-file-invalid.exception.js';
import { PostmanCollectionFileMissingException } from '../exceptions/postman-collection-file-missing.exception.js';
import { PostmanCollectionNotFoundException } from '../exceptions/postman-collection-not-found.exception.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanMergeOutcome } from '../interfaces/i-postman-merge-outcome.js';
import type { IPostmanPushOutcome } from '../interfaces/i-postman-push-outcome.js';
import type { IPostmanPushRequest } from '../interfaces/i-postman-push-request.js';
import type { IPostmanRemoteCollection } from '../interfaces/i-postman-remote-collection.js';
import { PostmanApiClient } from './postman-api-client.service.js';
import type { PostmanCollectionMergeService } from './postman-collection-merge.service.js';
import type { PostmanCollectionSchemaService } from './postman-collection-schema.service.js';
import { listRequestItems } from './postman-request-items.function.js';

/** The `readdir` failures that mean `--out` is not there, which reads as "no collection file". */
const absentDirectoryCodes: readonly string[] = ['ENOENT', 'ENOTDIR'];

/**
 * `stainlex postman push` (F49 design 2 §5.1, D159, D160, D163): uploads the collection file `generate` wrote into the
 * user's Postman collection, merged with what the team edited there, or creates the collection with `--create`.
 *
 * @remarks
 * It reads only the file, never the spec, the config or the converter. Every check that needs no request comes first:
 * the key, then the one file and its v2.1 schema. Then one `GET`, the merge, and one `PUT` when something changed;
 * `--dry-run` stops after the `GET`. A missing collection with `--create` is one `POST` to the named workspace. The
 * key goes only to `PostmanApiClient`, which sends it in the `x-api-key` header and nowhere else.
 */
export class PostmanPushService {
  /**
   * @param httpRequester - sends every Postman API request; specs pass an in-memory fake.
   * @param timer - waits out a rate limit's `Retry-After`.
   * @param schemaService - validates the file against the vendored Postman collection v2.1 schema.
   * @param mergeService - builds the `PUT` body and the change report from the file and the remote collection.
   */
  constructor(
    private readonly httpRequester: IHttpRequester,
    private readonly timer: ITimer,
    private readonly schemaService: PostmanCollectionSchemaService,
    private readonly mergeService: Pick<PostmanCollectionMergeService, 'merge'>,
  ) {}

  /**
   * Pushes the collection file under `--out`.
   *
   * @param request - the flags and the key, after the front end's usage checks.
   * @returns the change report, and the collection created when `--create` made one.
   * @throws PostmanApiKeyMissingException (`Postman/ApiKeyMissing`, exit 2) when the key is unset or empty.
   * @throws PostmanCollectionFileMissingException (`Postman/CollectionFileMissing`, exit 2) when `--out` holds no
   *   collection file.
   * @throws PostmanCollectionFileAmbiguousException (`stainlex.postmanCollectionFile`, exit 2) when it holds several.
   * @throws PostmanCollectionFileInvalidException (`Postman/CollectionFileInvalid`, exit 1) when the file is not JSON,
   *   fails the v2.1 schema or is over Postman's 100 MB.
   * @throws PostmanCollectionNotFoundException (`Postman/CollectionNotFound`, exit 1) when the UID names no collection
   *   and `--create` is not given; the client's other refusals (`Postman/AccessDenied`, `Postman/RateLimited`,
   *   `Postman/RequestFailed`) pass through unchanged.
   */
  async push(request: IPostmanPushRequest): Promise<IPostmanPushOutcome> {
    const apiKey = request.apiKey;
    if (apiKey === null || apiKey === '') {
      throw new PostmanApiKeyMissingException(request.apiKeyVariable);
    }
    const collection = await this.readCollectionFile(request);
    const client = new PostmanApiClient(this.httpRequester, this.timer, {
      baseUrl: request.apiUrl,
      apiKey,
    });
    const remote = await this.readRemote(client, request);
    if (remote !== null && request.collectionUid !== null) {
      const merged = this.mergeService.merge(collection, remote, request.isPruning);
      return this.update(client, request.collectionUid, merged, request.isDryRun);
    }
    if (request.workspaceId === null) {
      throw new Error(
        'postman push was asked for neither a collection UID nor --create; the front end refuses that first.',
      );
    }
    return this.create(client, request.workspaceId, collection, request.isDryRun);
  }

  /**
   * Reads and validates the one collection file under `--out`, before any request.
   *
   * @param request - the start directory and `--out`.
   * @returns the collection, valid against the v2.1 schema.
   */
  private async readCollectionFile(request: IPostmanPushRequest): Promise<IPostmanCollection> {
    const directory = resolve(request.startDirectory, request.outputDirectory);
    const fileNames = await this.listCollectionFileNames(directory);
    const [fileName] = fileNames;
    if (fileName === undefined) {
      throw new PostmanCollectionFileMissingException(request.outputDirectory);
    }
    if (fileNames.length > 1) {
      throw new PostmanCollectionFileAmbiguousException(request.outputDirectory, fileNames);
    }
    const path = join(directory, fileName);
    const { size } = await stat(path);
    if (size > postmanApiMaxCollectionBytes) {
      throw new PostmanCollectionFileInvalidException(
        '',
        `the file is ${String(size)} bytes, over Postman's limit of ${String(postmanApiMaxCollectionBytes)} bytes`,
      );
    }
    return this.schemaService.requireValidCollection(await readFile(path, 'utf8'));
  }

  /**
   * Lists the collection files directly under a directory.
   *
   * @param directory - `--out`, absolute.
   * @returns the names of its `*.postman_collection.json` files, sorted; none when the directory is missing.
   */
  private async listCollectionFileNames(directory: string): Promise<string[]> {
    let entries: Dirent[];
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      const isAbsent =
        error instanceof Error &&
        'code' in error &&
        absentDirectoryCodes.includes(String(error.code));
      if (isAbsent) {
        return [];
      }
      throw error;
    }
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(postmanCollectionFileSuffix))
      .map((entry) => entry.name)
      .sort();
  }

  /**
   * Reads the remote collection.
   *
   * @param client - the API client.
   * @param request - the UID and whether `--create` is given.
   * @returns the remote collection, or `null` when there is no UID, or Postman has none and `--create` is given.
   */
  private async readRemote(
    client: PostmanApiClient,
    request: IPostmanPushRequest,
  ): Promise<IPostmanRemoteCollection | null> {
    if (request.collectionUid === null) {
      return null;
    }
    try {
      return await client.readCollection(request.collectionUid);
    } catch (error) {
      if (error instanceof PostmanCollectionNotFoundException && request.workspaceId !== null) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Replaces the remote collection with the merged body when something changed, unless `--dry-run`.
   *
   * @param client - the API client.
   * @param collectionUid - the collection.
   * @param merged - the merge of the file into the remote collection.
   * @param isDryRun - `--dry-run`: send nothing.
   * @returns the change report; no `PUT` was sent under `--dry-run` or when nothing changed.
   */
  private async update(
    client: PostmanApiClient,
    collectionUid: string,
    merged: IPostmanMergeOutcome,
    isDryRun: boolean,
  ): Promise<IPostmanPushOutcome> {
    if (merged.isChanged && !isDryRun) {
      await client.replaceCollection(collectionUid, merged.body);
    }
    return {
      collectionUid,
      added: merged.added,
      changed: merged.changed,
      removed: merged.removed,
      kept: merged.kept,
      unchangedCount: merged.unchangedCount,
      isChanged: merged.isChanged,
      isCollectionChanged: merged.isCollectionChanged,
      created: null,
      workspaceId: null,
      diagnostics: merged.diagnostics,
    };
  }

  /**
   * Creates the collection in the workspace (D159), unless `--dry-run`.
   *
   * @param client - the API client.
   * @param workspaceId - `--workspace`.
   * @param collection - the file's collection; the client removes every ID before sending it.
   * @param isDryRun - `--dry-run`: send nothing.
   * @returns every request of the file as added, and the new collection's UID.
   */
  private async create(
    client: PostmanApiClient,
    workspaceId: string,
    collection: IPostmanCollection,
    isDryRun: boolean,
  ): Promise<IPostmanPushOutcome> {
    const created = isDryRun ? null : await client.createCollection(workspaceId, collection);
    return {
      collectionUid: created?.uid ?? null,
      added: listRequestItems(collection.item).map(({ name }) => name ?? ''),
      changed: [],
      removed: [],
      kept: [],
      unchangedCount: 0,
      isChanged: true,
      isCollectionChanged: false,
      created,
      workspaceId,
      diagnostics: [],
    };
  }
}
