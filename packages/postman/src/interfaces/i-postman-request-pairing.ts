import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IPostmanMethodEntry } from './i-postman-method-entry.js';
import type { IPostmanRequestItem } from './i-postman-request-item.js';

/** One converter request with the SDK methods bound to its endpoint (F49 design §3.4, PC-5). */
export interface IPostmanRequestPairing {
  /** The converter's request item. */
  request: IPostmanRequestItem;
  /** The methods on the endpoint in walk order: the first owns the request, the rest are aliases named in its description. */
  entries: readonly IPostmanMethodEntry[];
}

/** The keys `pairRequests` sorts left-over converter requests by (F49 design §3.4, PC-4). */
export interface IPostmanPairingScope {
  /** The key of every method the model binds, before the drop rules (`PostmanMethodIndexService.listBoundKeys`). */
  boundKeys: ReadonlySet<string>;
  /** The key of every operation of the transformed spec (`PostmanRequestMatchService.listSpecKeys`). */
  specKeys: ReadonlySet<string>;
}

/** What matching the converter's requests to the SDK's methods found. */
export interface IPostmanRequestPairingResult {
  /** The pairings, in the SDK's walk order of each pairing's first entry. */
  pairings: readonly IPostmanRequestPairing[];
  /** The converter requests that match no method and no spec operation: a fault in the key on one side. */
  unmatchedRequests: readonly IPostmanRequestItem[];
  /** The count of converter requests for spec operations no method binds (PC-4): dropped, no diagnostic. */
  requestsNotInSdk: number;
  /** The kept methods no converter request matches, in walk order. */
  unconvertedMethods: readonly IPostmanMethodEntry[];
  /** `Postman/RequestUnmatched` and `Postman/MethodNotConverted` findings, one per request in `unmatchedRequests` and per method in `unconvertedMethods`. */
  diagnostics: readonly IDiagnostic[];
}

/** A converter request no method or spec operation matches, with the key it was looked up by. */
export interface IPostmanUnmatchedRequest {
  /** The converter's request item. */
  request: IPostmanRequestItem;
  /** The request's key, `<VERB> <path>`. */
  key: string;
}
