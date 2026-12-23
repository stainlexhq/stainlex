import type { IResourceModel, ISdkModel } from '@stainlex/sdk-model';

import type { IPostmanAssembly } from '../interfaces/i-postman-assembly.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanFolder, TPostmanItem } from '../interfaces/i-postman-folder.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';
import type { IPostmanRequestPairing } from '../interfaces/i-postman-request-pairing.js';
import { listRequestItems } from './postman-request-items.function.js';

/**
 * Reshapes the converter's collection into one shaped like the SDK (F49 design §3.3, §3.4).
 *
 * @remarks
 * Only the grouping, the names and the descriptions change: each request's URL, headers, body and saved responses
 * are the converter's, and the collection's `info`, variables and scripts are kept as the converter wrote them. IDs
 * are not touched here; the identity step derives them from the names this writes.
 *
 * The result is a shallow reshaping: each request item is a new object, but its nested objects (URL, headers, body,
 * saved responses) and the collection's `info` and `variable` are the converter's own, shared with the converter's
 * output. The steps after this one, auth and `applyStableIds`, change them in place, so the converter's collection is
 * not reused once assembled.
 */
export class PostmanCollectionAssemblerService {
  /**
   * Builds the collection: one folder per resource in config order, sub-resources nested, each holding its methods'
   * requests in walk order; the client's methods at the root after the folders. A resource with no request below it
   * has no folder. A converter request bound to no method is not passed in (PC-4): the pairing counts it.
   *
   * @param converted - the converter's collection.
   * @param pairings - each kept converter request with the methods on its endpoint, in walk order of the first; the
   *   first method owns the request, the others are named in its description (PC-5).
   * @param model - the SDK model, for the resource tree's order, names and descriptions.
   * @returns the reshaped collection and the counts `generate`'s summary prints, counted in the built tree.
   * @throws Error when a pairing holds no method, or when the tree places a different number of requests than there
   *   are pairings (a pairing whose folder path names no resource): faults in stainlex, not findings.
   */
  assemble(
    converted: IPostmanCollection,
    pairings: readonly IPostmanRequestPairing[],
    model: ISdkModel,
  ): IPostmanAssembly {
    const requestsByFolder = this.groupRequestsByFolder(pairings);
    const folders = model.resources.flatMap((resource) =>
      this.buildFolder(resource, [], requestsByFolder),
    );
    const clientRequests = requestsByFolder.get(this.toFolderKey([])) ?? [];
    const item = [...folders, ...clientRequests];
    const requestCount = listRequestItems(item).length;
    if (requestCount !== pairings.length) {
      throw new Error(
        `The Postman collection places ${String(requestCount)} requests for ${String(pairings.length)} pairings.`,
      );
    }
    return {
      collection: { ...converted, item },
      requestCount,
      folderCount: this.countFolders(folders),
    };
  }

  /**
   * Renames each paired request and groups it under its owning method's folder path, keeping walk order.
   *
   * @param pairings - the pairings, in walk order.
   * @returns the request items keyed by `toFolderKey` of the owner's folder path.
   */
  private groupRequestsByFolder(
    pairings: readonly IPostmanRequestPairing[],
  ): Map<string, IPostmanRequestItem[]> {
    const requestsByFolder = new Map<string, IPostmanRequestItem[]>();
    for (const pairing of pairings) {
      const [owner, ...aliases] = pairing.entries;
      if (owner === undefined) {
        throw new Error('A Postman request pairing holds no SDK method.');
      }
      const key = this.toFolderKey(owner.folderPath);
      const requests = requestsByFolder.get(key) ?? [];
      requests.push(
        this.toRequestItem(
          pairing.request,
          owner.methodPath,
          owner.method.description,
          aliases.map(({ methodPath }) => methodPath),
        ),
      );
      requestsByFolder.set(key, requests);
    }
    return requestsByFolder;
  }

  /**
   * Builds a resource's folder: its own requests first, then its sub-resources' folders, as the SDK walks them.
   *
   * @param resource - the resource.
   * @param parentPath - the names of the resources above it, outermost first.
   * @param requestsByFolder - the renamed requests, from `groupRequestsByFolder`.
   * @returns the folder, or none when no request sits in it or below it.
   */
  private buildFolder(
    resource: IResourceModel,
    parentPath: readonly string[],
    requestsByFolder: ReadonlyMap<string, readonly IPostmanRequestItem[]>,
  ): IPostmanFolder[] {
    const folderPath = [...parentPath, resource.name];
    const subfolders = resource.subresources.flatMap((subresource) =>
      this.buildFolder(subresource, folderPath, requestsByFolder),
    );
    const requests = requestsByFolder.get(this.toFolderKey(folderPath)) ?? [];
    if (requests.length === 0 && subfolders.length === 0) {
      return [];
    }
    const item = [...requests, ...subfolders];
    if (resource.description === null) {
      return [{ name: resource.name, item }];
    }
    return [{ name: resource.name, description: resource.description, item }];
  }

  /**
   * Names a converter request by its owning method's dotted path and writes its description: the converter's own
   * name (the operation's summary), the operation's description, then the aliases, each paragraph only when present.
   *
   * @param item - the converter's request item, otherwise kept as it is.
   * @param methodPath - the owning method's dotted path, such as `cards.transactions.list`.
   * @param operationDescription - the operation's description, or `null`.
   * @param aliasPaths - the other methods bound to the endpoint, in walk order.
   * @returns a new request item; the converter's is not changed.
   */
  private toRequestItem(
    item: IPostmanRequestItem,
    methodPath: string,
    operationDescription: string | null,
    aliasPaths: readonly string[],
  ): IPostmanRequestItem {
    const paragraphs = [item.name, operationDescription];
    if (aliasPaths.length > 0) {
      paragraphs.push(`Also called as ${aliasPaths.map((path) => `\`${path}\``).join(', ')}.`);
    }
    const description = paragraphs
      .filter((paragraph): paragraph is string => paragraph !== undefined && paragraph !== null)
      .filter((paragraph) => paragraph.length > 0)
      .join('\n\n');
    const request =
      typeof item.request === 'string' ? item.request : { ...item.request, description };
    return { ...item, name: methodPath, request };
  }

  /**
   * Counts the folders in a list of items, nested ones included.
   *
   * @param items - the items.
   * @returns how many of them, and of their descendants, are folders.
   */
  private countFolders(items: readonly TPostmanItem[]): number {
    let count = 0;
    for (const item of items) {
      if ('item' in item) {
        count += 1 + this.countFolders(item.item);
      }
    }
    return count;
  }

  /**
   * Keys a folder path for the grouping map.
   *
   * @param folderPath - the resource names, outermost first; empty for the root.
   * @returns the names joined by dots: resource names hold none, and the root is the empty string.
   */
  private toFolderKey(folderPath: readonly string[]): string {
    return folderPath.join('.');
  }
}
