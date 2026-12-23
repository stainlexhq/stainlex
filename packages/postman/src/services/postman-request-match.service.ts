import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { JsonValue } from '@stainlex/config';
import { HttpMethod, type IMethodModel } from '@stainlex/sdk-model';

import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanMethodEntry } from '../interfaces/i-postman-method-entry.js';
import type { IPostmanRequest } from '../interfaces/i-postman-request.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';
import type {
  IPostmanPairingScope,
  IPostmanRequestPairing,
  IPostmanRequestPairingResult,
  IPostmanUnmatchedRequest,
} from '../interfaces/i-postman-request-pairing.js';
import { buildPostmanDiagnostic } from './postman-diagnostic.function.js';
import { listRequestItems } from './postman-request-items.function.js';

/** What becomes of a converter request: see `classifyRequest`. */
type TRequestFate = 'paired' | 'notInSdk' | 'hidden' | 'unmatched';

/** The verbs a path item may hold an operation under, as spec keys. */
const httpMethodNames: readonly string[] = Object.values(HttpMethod);

/** The `:name` form the converter writes for a path parameter. */
const colonSegmentPattern = /^:(.+)$/u;

/** The `{{name}}` form the converter writes for a path parameter inside a segment, as in `{id}.json`. */
const variableSegmentPattern = /\{\{([^{}]+)\}\}/gu;

/** The scheme and host of a URL written as text, or a leading `{{variable}}` host. */
const urlHostPattern = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]*|\{\{[^}]*\}\})/iu;

/**
 * Keys converter requests and SDK methods the same way and pairs them (F49 design §3.4).
 */
export class PostmanRequestMatchService {
  /**
   * Keys a converter request by its verb and path, ignoring its host, so an operation with its own server still
   * matches.
   *
   * @param request - the converter's request.
   * @returns `<VERB> <path>` with each `:name` segment written back as `{name}`: `GET /cards/{card_id}`.
   */
  toRequestKey(request: IPostmanRequest): string {
    const path = this.listPathSegments(request)
      .map((segment) =>
        segment.replace(colonSegmentPattern, '{$1}').replace(variableSegmentPattern, '{$1}'),
      )
      .join('/');
    return `${(request.method ?? 'GET').toUpperCase()} /${path}`;
  }

  /**
   * Keys an SDK method by its verb and path template.
   *
   * @param method - the method.
   * @returns `<VERB> <path>`, for example `GET /cards/{card_id}`.
   */
  toMethodKey(method: IMethodModel): string {
    return `${method.httpMethod.toUpperCase()} ${method.path}`;
  }

  /**
   * Lists the keys of the operations a spec declares, for the split of {@link pairRequests}.
   *
   * @param paths - the transformed spec's `paths` object (the document the converter got), or `undefined` when it has none.
   * @returns each operation's `<VERB> <path>`, the path as the spec spells it.
   */
  listSpecKeys(paths: JsonValue | undefined): Set<string> {
    const pathItems = typeof paths === 'object' && paths !== null ? Object.entries(paths) : [];
    return new Set(
      pathItems.flatMap(([path, item]) =>
        typeof item === 'object' && item !== null
          ? Object.keys(item)
              .filter((key) => httpMethodNames.includes(key))
              .map((verb) => `${verb.toUpperCase()} ${path}`)
          : [],
      ),
    );
  }

  /**
   * Pairs each converter request with the kept methods on its endpoint, and sorts the rest by why it is left over (F49
   * design §3.4, PC-4): a request the model binds to a method the config hides is dropped silently; a request for an
   * operation no method binds is counted in `requestsNotInSdk`, with no diagnostic; only a request in neither case
   * is a key fault and warns.
   *
   * @param converted - the converter's collection.
   * @param entries - the kept methods in walk order, from `PostmanMethodIndexService.listKeptMethods`.
   * @param scope - the keys of every bound method and of every spec operation.
   * @returns the pairings in walk order, the left-over requests and methods, and the Warnings.
   */
  pairRequests(
    converted: IPostmanCollection,
    entries: readonly IPostmanMethodEntry[],
    scope: IPostmanPairingScope,
  ): IPostmanRequestPairingResult {
    const entriesByKey = this.groupEntriesByKey(entries);
    const requestsByKey = new Map<string, IPostmanRequestItem>();
    const unmatched: IPostmanUnmatchedRequest[] = [];
    let requestsNotInSdk = 0;
    for (const request of listRequestItems(converted.item)) {
      const key = this.toItemKey(request);
      const fate = this.classifyRequest(
        key,
        entriesByKey.has(key) && !requestsByKey.has(key),
        scope,
      );
      if (fate === 'paired') {
        requestsByKey.set(key, request);
      } else if (fate === 'notInSdk') {
        requestsNotInSdk += 1;
      } else if (fate === 'unmatched') {
        unmatched.push({ request, key });
      }
    }
    const unconvertedMethods = entries.filter(({ key }) => !requestsByKey.has(key));
    return {
      pairings: [...entriesByKey].flatMap(([key, keyEntries]): IPostmanRequestPairing[] => {
        const request = requestsByKey.get(key);
        return request === undefined ? [] : [{ request, entries: keyEntries }];
      }),
      unmatchedRequests: unmatched.map(({ request }) => request),
      unconvertedMethods,
      requestsNotInSdk,
      diagnostics: [
        ...unmatched.map(({ request, key }) =>
          buildPostmanDiagnostic(
            'Postman/RequestUnmatched',
            DiagnosticSeverity.warning,
            `The converter request "${request.name ?? ''}" (${key}) matches no SDK method and no spec operation.`,
          ),
        ),
        ...unconvertedMethods.map(({ methodPath, key }) =>
          buildPostmanDiagnostic(
            'Postman/MethodNotConverted',
            DiagnosticSeverity.warning,
            `The SDK method ${methodPath} (${key}) has no converter request.`,
          ),
        ),
      ],
    };
  }

  private groupEntriesByKey(
    entries: readonly IPostmanMethodEntry[],
  ): Map<string, IPostmanMethodEntry[]> {
    const entriesByKey = new Map<string, IPostmanMethodEntry[]>();
    for (const entry of entries) {
      entriesByKey.set(entry.key, [...(entriesByKey.get(entry.key) ?? []), entry]);
    }
    return entriesByKey;
  }

  /** Keys a request item; a request written as text (a bare URL) has no verb and keys as ``. */
  private toItemKey(item: IPostmanRequestItem): string {
    return typeof item.request === 'string' ? '' : this.toRequestKey(item.request);
  }

  /**
   * Decides what becomes of one converter request (see {@link pairRequests}).
   *
   * @param key - the request's key.
   * @param isPairable - whether a kept method holds the key and no earlier request took it.
   * @param scope - the bound and spec keys.
   * @returns `paired`, `notInSdk` (counted), `hidden` (dropped silently) or `unmatched` (a key fault).
   */
  private classifyRequest(
    key: string,
    isPairable: boolean,
    scope: IPostmanPairingScope,
  ): TRequestFate {
    if (isPairable) {
      return 'paired';
    }
    if (scope.boundKeys.has(key)) {
      return 'hidden';
    }
    return scope.specKeys.has(key) ? 'notInSdk' : 'unmatched';
  }

  private listPathSegments(request: IPostmanRequest): string[] {
    const { url } = request;
    if (typeof url === 'string') {
      const [withoutQuery = ''] = url.split(/[?#]/u);
      return withoutQuery.replace(urlHostPattern, '').replace(/^\//u, '').split('/');
    }
    const path = url?.path;
    if (!Array.isArray(path)) {
      return [];
    }
    const segments: readonly JsonValue[] = path;
    return segments.flatMap((segment) => {
      if (typeof segment === 'string') {
        return [segment];
      }
      const value =
        typeof segment === 'object' && segment !== null
          ? Object.entries(segment).find(([name]) => name === 'value')?.[1]
          : undefined;
      return typeof value === 'string' ? [value] : [];
    });
  }
}
