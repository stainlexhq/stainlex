import type { JsonValue } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanFolder, TPostmanItem } from '../interfaces/i-postman-folder.js';
import type { IPostmanItemOutline } from '../interfaces/i-postman-item-outline.js';
import type { IPostmanMergeOutcome } from '../interfaces/i-postman-merge-outcome.js';
import type {
  IPostmanMergeState,
  IPostmanRemoteRequestPlace,
} from '../interfaces/i-postman-merge-state.js';
import type {
  IPostmanRemoteCollection,
  IPostmanRemoteItem,
} from '../interfaces/i-postman-remote-collection.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';
import type { IPostmanVariable } from '../interfaces/i-postman-variable.js';
import { buildPostmanDiagnostic } from './postman-diagnostic.function.js';
import { isContainedIn, toComparableJson } from './postman-json-comparison.function.js';
import type { PostmanRequestMatchService } from './postman-request-match.service.js';
import type { PostmanRequestMergeService } from './postman-request-merge.service.js';

/**
 * Merges the collection `generate` wrote into the one in the user's Postman workspace, building push's `PUT` body
 * (design 2, §6, PC-12, D162).
 *
 * @remarks
 * Stainlex owns `info.name`, `info.schema`, the collection auth, the generated variables, the folders' tree and
 * names, and the generated requests (`PostmanRequestMergeService` merges each one). The team owns the collection
 * description, the collection scripts, a folder's scripts and description (R18), and every other variable. Every matched element keeps its remote ID, so a fork sees changed
 * requests rather than every request replaced. A remote request no generated one matches is kept at its place, in a
 * folder kept only for it when its folder is gone, with a `Postman/RequestKept` Warning, unless `--prune` removes it.
 */
export class PostmanCollectionMergeService {
  /**
   * @param requestMatchService - keys each remote request by its `method` and `url.path`.
   * @param requestMergeService - matches and merges each generated request.
   */
  constructor(
    private readonly requestMatchService: PostmanRequestMatchService,
    private readonly requestMergeService: PostmanRequestMergeService,
  ) {}

  /**
   * Builds the collection push sends and the change report.
   *
   * @param local - the collection read from the file `generate` wrote.
   * @param remote - the collection `GET /collections/{id}` returned.
   * @param isPruning - whether `--prune` was given: remote requests no generated one matches are removed, not kept.
   * @returns the `PUT` body, the requests added, changed, removed and kept, the unchanged count, whether the body
   *   changes the remote at all (when not, push sends nothing), and the `Postman/RequestKept` Warnings.
   */
  merge(
    local: IPostmanCollection,
    remote: IPostmanRemoteCollection,
    isPruning: boolean,
  ): IPostmanMergeOutcome {
    const state = this.indexRemote(remote);
    const item = this.mergeItems(local.item, [], state);
    const leftovers = state.remoteRequests.filter(
      (place) => !state.matchedRequests.has(place.item),
    );
    const kept = isPruning ? [] : leftovers;
    for (const place of kept) {
      this.placeKeptRequest(item, place, state);
    }
    const body: IPostmanCollection = {
      ...local,
      info: {
        ...local.info,
        _postman_id: remote.info._postman_id,
        description: remote.info.description ?? local.info.description,
      },
      item,
      event: remote.event,
      variable: this.mergeVariables(local.variable, remote.variable),
    };
    const isCollectionChanged = this.isCollectionChanged(body, remote);
    const removed = isPruning ? leftovers.map(({ item: request }) => request.name ?? '') : [];
    const isRequestChanged =
      state.added.length > 0 || state.changed.length > 0 || removed.length > 0;
    return {
      body,
      added: state.added,
      changed: state.changed,
      removed,
      kept: kept.map(({ item: request }) => request.name ?? ''),
      unchangedCount: state.unchangedCount,
      isChanged: isRequestChanged || isCollectionChanged,
      isCollectionChanged,
      diagnostics: kept.map((place) => this.buildKeptWarning(place)),
    };
  }

  /**
   * Tells whether the body changes what stainlex owns outside the requests: a folder renamed or moved, the auth, a
   * generated variable, the collection's name.
   *
   * Both sides are compared through `toComparableJson`, and the tree only by its outline ({@link toItemOutline}), so
   * what the Postman API adds or drops on its own, and what the per-request test already decided, is no change.
   * `info.schema` is left out: stainlex writes it as a constant, and the Postman API may return it in its older
   * `getpostman.com` form.
   *
   * @param body - the `PUT` body.
   * @param remote - the remote collection.
   * @returns `true` when the remote does not already hold everything the body sets there.
   */
  private isCollectionChanged(body: IPostmanCollection, remote: IPostmanRemoteCollection): boolean {
    return !isContainedIn(this.toComparableCollection(body), this.toComparableCollection(remote));
  }

  /**
   * Reduces a collection to what the collection-change test compares: its tree as an outline and its `info` without
   * the schema URL.
   *
   * @param collection - the body or the remote collection.
   * @returns the collection as comparable JSON, with an outlined tree and no `info.schema`.
   */
  private toComparableCollection(
    collection: IPostmanCollection | IPostmanRemoteCollection,
  ): JsonValue | undefined {
    const { schema: _schema, ...info } = collection.info;
    return toComparableJson({ ...collection, info, item: this.toItemOutline(collection.item) });
  }

  /**
   * Reduces a tree to its outline: each item's ID and name, and a folder's children.
   *
   * @param items - a collection's or folder's items, generated or remote.
   * @returns the outline, in order.
   */
  private toItemOutline(items: readonly IPostmanItemOutline[]): IPostmanItemOutline[] {
    return items.map(({ id, name, item }) => ({
      id,
      name,
      item: item === undefined ? undefined : this.toItemOutline(item),
    }));
  }

  /** Lists every remote request and folder, before any generated request takes one. */
  private indexRemote(remote: IPostmanRemoteCollection): IPostmanMergeState {
    const state: IPostmanMergeState = {
      remoteRequests: [],
      remoteRequestsByKey: new Map(),
      remoteFoldersByPath: new Map(),
      matchedRequests: new Set(),
      added: [],
      changed: [],
      unchangedCount: 0,
    };
    this.indexRemoteItems(remote.item, [], [], state);
    return state;
  }

  /** Walks one remote list: a folder is indexed by its name path, a request by its key (the first of a key wins). */
  private indexRemoteItems(
    items: readonly IPostmanRemoteItem[],
    folderPath: string[],
    positions: number[],
    state: IPostmanMergeState,
  ): void {
    items.forEach((item, position) => {
      const itemPositions = [...positions, position];
      if (item.item !== undefined) {
        const path = [...folderPath, item.name ?? ''];
        state.remoteFoldersByPath.set(JSON.stringify(path), item);
        this.indexRemoteItems(item.item, path, itemPositions, state);
        return;
      }
      const key = this.requestMatchService.toRequestKey(item.request ?? {});
      state.remoteRequests.push({ item, key, folderPath, positions: itemPositions });
      if (!state.remoteRequestsByKey.has(key)) {
        state.remoteRequestsByKey.set(key, item);
      }
    });
  }

  /**
   * Rebuilds a generated list: each request merges; each folder takes the ID of the remote folder of its name path,
   * and that folder's scripts and description, which the team owns (R18); the generated description only when the
   * remote folder has none.
   */
  private mergeItems(
    items: readonly TPostmanItem[],
    folderPath: string[],
    state: IPostmanMergeState,
  ): TPostmanItem[] {
    return items.map((item) => {
      if (!('item' in item)) {
        return this.requestMergeService.mergeRequest(item, state);
      }
      const path = [...folderPath, item.name ?? ''];
      const remoteFolder = state.remoteFoldersByPath.get(JSON.stringify(path));
      const folder: IPostmanFolder = { ...item, item: this.mergeItems(item.item, path, state) };
      if (remoteFolder === undefined) {
        return folder;
      }
      return {
        ...folder,
        id: remoteFolder.id,
        event: remoteFolder.event,
        description: remoteFolder.description ?? item.description,
      };
    });
  }

  /**
   * Puts a kept remote request back at its place: in the folder of its name path, at its remote index (or last when
   * the list is shorter); a folder the generated tree lacks is the remote one, kept only for it.
   */
  private placeKeptRequest(
    body: TPostmanItem[],
    place: IPostmanRemoteRequestPlace,
    state: IPostmanMergeState,
  ): void {
    const siblings = place.folderPath.reduce(
      (items, _name, depth) =>
        this.findOrInsertFolder(
          items,
          place.folderPath.slice(0, depth + 1),
          place.positions[depth] ?? items.length,
          state,
        ).item,
      body,
    );
    this.insertAt(
      siblings,
      place.positions.at(-1) ?? siblings.length,
      this.toKeptRequest(place.item),
    );
  }

  /**
   * Copies a kept remote request into the body without Postman's `uid`s (on the item and its examples), which the
   * `PUT` does not take back; whether Postman accepts the rest of a kept item as it is is checked at task 1416.
   *
   * @param remote - the kept remote request.
   * @returns the request push sends back.
   */
  private toKeptRequest(remote: IPostmanRemoteItem): IPostmanRequestItem {
    const { item: _children, response, ...request } = this.withoutUid(remote);
    return {
      ...request,
      request: request.request ?? {},
      response: response?.map(({ uid: _responseUid, ...example }) => example),
    };
  }

  /**
   * Drops the `uid` Postman added to a remote item.
   *
   * @param remote - a remote request or folder.
   * @returns the item without its `uid`.
   */
  private withoutUid(remote: IPostmanRemoteItem): Omit<IPostmanRemoteItem, 'uid'> {
    const { uid: _uid, ...item } = remote;
    return item;
  }

  /**
   * Finds the folder of a name path's last name in a list, or inserts the remote folder of that path, emptied and
   * without its `uid`, kept only for the kept requests.
   *
   * @param items - the list to look in, which may grow by the folder.
   * @param path - the folder's name path.
   * @param position - where to insert it: its remote index.
   * @param state - holds the remote folders by name path.
   * @returns the folder, found or inserted.
   */
  private findOrInsertFolder(
    items: TPostmanItem[],
    path: string[],
    position: number,
    state: IPostmanMergeState,
  ): IPostmanFolder {
    const name = path.at(-1);
    const existing = items.find(
      (item): item is IPostmanFolder => 'item' in item && item.name === name,
    );
    if (existing !== undefined) {
      return existing;
    }
    const remoteFolder = state.remoteFoldersByPath.get(JSON.stringify(path));
    const keptFolder: IPostmanFolder =
      remoteFolder === undefined
        ? { name, item: [] }
        : { ...this.withoutUid(remoteFolder), item: [] };
    this.insertAt(items, position, keptFolder);
    return keptFolder;
  }

  /**
   * Inserts an item at an index, or last when the list is shorter.
   *
   * @param items - the list, changed in place.
   * @param position - the index.
   * @param item - the item.
   */
  private insertAt(items: TPostmanItem[], position: number, item: TPostmanItem): void {
    items.splice(Math.min(position, items.length), 0, item);
  }

  /** The generated variables (`baseUrl`, the server variables), then every remote variable of another key. */
  private mergeVariables(
    generated: readonly IPostmanVariable[] | undefined,
    remote: readonly IPostmanVariable[] | undefined,
  ): IPostmanVariable[] | undefined {
    const generatedKeys = new Set((generated ?? []).map(({ key }) => key));
    const teamVariables = (remote ?? []).filter(({ key }) => !generatedKeys.has(key));
    if (generated === undefined && teamVariables.length === 0) {
      return undefined;
    }
    return [...(generated ?? []), ...teamVariables];
  }

  /**
   * Builds the `Postman/RequestKept` Warning for a remote request no generated one matches.
   *
   * @param place - the kept request, its key and its place.
   * @returns the Warning, naming the request and its key.
   */
  private buildKeptWarning(place: IPostmanRemoteRequestPlace): IDiagnostic {
    return buildPostmanDiagnostic(
      'Postman/RequestKept',
      DiagnosticSeverity.warning,
      `The remote request "${place.item.name ?? ''}" (${place.key}) matches no generated request; it is kept. Push with --prune to remove it.`,
    );
  }
}
