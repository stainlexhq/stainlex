import type { ChangeTargetKind, IContentRequest } from '@stainlex/status';

import type { IJsonObject } from './i-json-value.js';
import type { IApiRoute } from './i-route.js';

/** One call of the API, once the frame has read it: the key is good, and the page is ours. */
export interface IApiCall {
  /** The page. */
  pageId: string;
  /** The values of the `<name>` parts of the path. They are the caller's text: never trust them. */
  parameters: ReadonlyMap<string, string>;
  /** What stands after the `?`. */
  query: URLSearchParams;
  /** What was sent, as JSON or as a form, whose values are all texts; empty for a call without a body. */
  body: IJsonObject;
  /** The headers of the request. */
  headers: Headers;
  /** Who asks, for the services that change the page. The change's id is the call's `Idempotency-Key`. */
  request: IContentRequest;
}

/** One call the API answers, as a resource describes it; `ApiFrameService` makes the line of the route table of it. */
export interface IApiCallLine extends Pick<IApiRoute, 'method' | 'scope'> {
  /** The path after the page, such as `/components/<id>`. */
  path: string;
  /**
   * What the address names. When it is missing the answer is 404; when the body names something that is missing, 422.
   */
  resource: ChangeTargetKind;
  /** Answers the call. What the services of the page throw, the frame turns into an answer. */
  answer: (call: IApiCall) => Promise<Response>;
}
