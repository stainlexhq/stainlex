import type { IPostmanRemoteItem } from './i-postman-remote-collection.js';

/** Where a remote request sits in the remote tree, for the merge to match it or to keep it at its place. */
export interface IPostmanRemoteRequestPlace {
  /** The remote request item. */
  item: IPostmanRemoteItem;
  /** Its key, `<VERB> <path>` (`PostmanRequestMatchService.toRequestKey`). */
  key: string;
  /** The names of the folders that hold it, outermost first; empty at the root. */
  folderPath: string[];
  /** Its index in each list on the way down: one per folder in `folderPath`, then its own. */
  positions: number[];
}

/** One merge's view of the remote collection and its running change report (design 2, §6). */
export interface IPostmanMergeState {
  /** Every remote request, in the remote tree's order. */
  remoteRequests: IPostmanRemoteRequestPlace[];
  /** The first remote request of each key: the one a generated request of that key matches. */
  remoteRequestsByKey: Map<string, IPostmanRemoteItem>;
  /** Every remote folder by its name path, as `JSON.stringify` of the names, outermost first. */
  remoteFoldersByPath: Map<string, IPostmanRemoteItem>;
  /** The remote requests a generated request matched. */
  matchedRequests: Set<IPostmanRemoteItem>;
  /** The names of the generated requests no remote request matched. */
  added: string[];
  /** The names of the matched requests whose generated fields differ. */
  changed: string[];
  /** The count of the matched requests whose generated fields are equal. */
  unchangedCount: number;
}
