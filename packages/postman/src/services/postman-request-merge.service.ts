import type { JsonValue } from '@stainlex/config';

import type { IPostmanMergeState } from '../interfaces/i-postman-merge-state.js';
import type {
  IPostmanRemoteItem,
  IPostmanRemoteResponse,
} from '../interfaces/i-postman-remote-collection.js';
import type { IPostmanRequest } from '../interfaces/i-postman-request.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';
import type { IPostmanResponse } from '../interfaces/i-postman-response.js';
import { isContainedIn, isSameJson, toComparableJson } from './postman-json-comparison.function.js';
import type { PostmanRequestMatchService } from './postman-request-match.service.js';

/**
 * Matches one generated request to a remote one and merges the two (design 2, §6, PC-12): stainlex owns the URL,
 * method, headers, body, auth, name and description; the team owns the request's scripts and the examples it saved.
 */
export class PostmanRequestMergeService {
  /**
   * @param requestMatchService - keys each side's request by its `method` and `url.path` (design §3.4).
   */
  constructor(private readonly requestMatchService: PostmanRequestMatchService) {}

  /**
   * Builds the request push sends for a generated request, and records it in the change report.
   *
   * A generated request matches the first remote request of its key, when no other generated request took it, never
   * by name, so a request renamed by hand still matches and gets its generated name back.
   *
   * @param generated - the request from the file `generate` wrote.
   * @param state - the merge's remote index; its `matchedRequests`, `added`, `changed` and `unchangedCount` are
   *   updated.
   * @returns the generated request as it is when nothing matches (added); otherwise the generated request with the
   *   remote ID, the remote scripts, the generated examples with the remote IDs of the same-named remote ones, then
   *   every remote example whose name the generated request does not hold.
   */
  mergeRequest(generated: IPostmanRequestItem, state: IPostmanMergeState): IPostmanRequestItem {
    const name = generated.name ?? '';
    // 1404's rule: a request written as text (a bare URL) has no verb and keys as ``.
    const key =
      typeof generated.request === 'string'
        ? ''
        : this.requestMatchService.toRequestKey(generated.request);
    const remote = state.remoteRequestsByKey.get(key);
    if (remote === undefined || state.matchedRequests.has(remote)) {
      state.added.push(name);
      return generated;
    }
    state.matchedRequests.add(remote);
    const merged: IPostmanRequestItem = {
      ...generated,
      id: remote.id,
      event: remote.event,
      response: this.mergeResponses(generated.response ?? [], remote.response ?? []),
    };
    if (this.isUnchanged(merged, remote)) {
      state.unchangedCount += 1;
    } else {
      state.changed.push(name);
    }
    return merged;
  }

  /**
   * Tells whether a merged request leaves its remote match as it is (design 2, §6: changed when any generated field
   * differs).
   *
   * The name is compared exactly. The description and the request are compared by what stainlex owns of them
   * ({@link toOwnedRequest}), both sides through `toComparableJson`, so a field the Postman API adds or drops on its
   * own (a header's `type`, `url.raw`, `body.options`, an empty `body` or list) is no change, while a header added by
   * hand, which the push removes, still is. The examples are compared by what the merge sends, as the Postman API adds
   * fields of its own to each, and without their `id`s, which Postman owns (§6): after a create, Postman's copy of an
   * example need not carry the ID the file gave it, and an ID alone is no change.
   *
   * @param merged - the request push sends.
   * @param remote - its remote match.
   * @returns `true` when sending `merged` changes nothing stainlex owns.
   */
  private isUnchanged(merged: IPostmanRequestItem, remote: IPostmanRemoteItem): boolean {
    return (
      merged.name === remote.name &&
      isSameJson(toComparableJson(merged.description), toComparableJson(remote.description)) &&
      isSameJson(this.toOwnedRequest(merged.request), this.toOwnedRequest(remote.request)) &&
      isContainedIn(
        this.toComparableExamples(merged.response),
        this.toComparableExamples(remote.response),
      )
    );
  }

  /**
   * Projects examples onto what the change test compares: each without its `id`, through `toComparableJson`.
   *
   * @param examples - a request's saved responses, or none.
   * @returns the examples as compared; `undefined` when there are none.
   */
  private toComparableExamples(
    examples: readonly IPostmanResponse[] | undefined,
  ): JsonValue | undefined {
    return toComparableJson(examples?.map(({ id: _id, ...example }) => example));
  }

  /**
   * Projects a request onto the fields stainlex owns (design 2, §6): the method; the request's description, where the
   * converter writes the operation's summary and description; the URL's host, path, query and variables (without the
   * `id` Postman gives each variable); the headers, without the `type` Postman adds to each; the body, without the
   * editor `options` Postman rewrites (the converter writes `headerFamily`, Postman may drop it); the auth.
   *
   * @param request - a request, a bare URL, or none.
   * @returns the projection through `toComparableJson`; a bare URL as it is.
   */
  private toOwnedRequest(request: IPostmanRequest | string | undefined): JsonValue | undefined {
    if (typeof request !== 'object') {
      return request;
    }
    const { url } = request;
    const ownedUrl =
      typeof url === 'object'
        ? {
            host: url.host,
            path: url.path,
            query: url.query,
            // Postman gives each path variable an `id` of its own, which it owns like every other ID (§6).
            variable: url.variable?.map(({ id: _id, ...variable }) => variable),
          }
        : url;
    const header = Array.isArray(request.header)
      ? request.header.map((entry: JsonValue) => this.withoutField(entry, 'type'))
      : request.header;
    return toComparableJson({
      method: request.method,
      description: request.description,
      url: ownedUrl,
      header,
      body: request.body === undefined ? undefined : this.withoutField(request.body, 'options'),
      auth: request.auth,
    });
  }

  /**
   * Drops one field the Postman API adds or rewrites on its own: a header entry's `type` (`"text"`), a body's
   * `options`.
   *
   * @param value - one header entry, or a body.
   * @param field - the field to drop.
   * @returns the value without the field; anything that is not an object as it is.
   */
  private withoutField(value: JsonValue, field: string): JsonValue {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return value;
    }
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== field));
  }

  /**
   * Replaces the remote examples by name: a generated one takes the ID of the first remote one of its name; a remote
   * one with a name the converter did not write is the team's, and is kept after the generated ones, without the
   * `uid` Postman added to it.
   *
   * @param generated - the generated request's examples.
   * @param remote - its remote match's examples.
   * @returns the examples push sends.
   */
  private mergeResponses(
    generated: readonly IPostmanResponse[],
    remote: readonly IPostmanRemoteResponse[],
  ): IPostmanResponse[] {
    const generatedNames = new Set(generated.map(({ name }) => name));
    return [
      ...generated.map((response) => {
        const remoteId = remote.find(({ name }) => name === response.name)?.id;
        return remoteId === undefined ? response : { ...response, id: remoteId };
      }),
      ...remote
        .filter(({ name }) => !generatedNames.has(name))
        .map(({ uid: _uid, ...example }) => example),
    ];
  }
}
