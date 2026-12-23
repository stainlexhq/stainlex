import type { JsonValue } from '@stainlex/config';

import type { IPostmanAuth } from './i-postman-auth.js';
import type { IPostmanEvent } from './i-postman-event.js';
import type { IPostmanRequest } from './i-postman-request.js';
import type { IPostmanResponse } from './i-postman-response.js';
import type { IPostmanUrl } from './i-postman-url.js';
import type { IPostmanVariable } from './i-postman-variable.js';

/** The `info` of a collection as `GET /collections/{id}` returns it: the fields push's merge reads. */
export interface IPostmanRemoteInfo {
  /** The collection's ID inside its owner's scope. */
  _postman_id: string;
  /** The collection's UID, `<ownerId>-<id>`. */
  uid?: string;
  /** The collection's name. */
  name: string;
  /** The description the team wrote: a plain string or a `{ content, type }` object (design 2, §6: team-owned). */
  description?: JsonValue;
  /** The URL of the schema the collection follows. */
  schema?: string;
  /** When Postman last changed it, as an ISO 8601 instant. */
  updatedAt?: string;
}

/** The URL of a remote request: the path the merge keys it by. */
export interface IPostmanRemoteUrl extends IPostmanUrl {
  /** The path segments. */
  path?: string[];
}

/** The request of a remote item: the merge keys it by `method` and `url.path` (design 2, §6). */
export interface IPostmanRemoteRequest extends IPostmanRequest {
  /** The URL, in parts. */
  url?: IPostmanRemoteUrl;
}

/** A saved example as the Postman API returns it. */
export interface IPostmanRemoteResponse extends IPostmanResponse {
  /** Postman's own `<ownerId>-<id>`, which push strips before sending the example back. */
  uid?: string;
}

/** A remote item: a folder, with its children, or a request, with its request. */
export interface IPostmanRemoteItem {
  /** The item's Postman ID. */
  id: string;
  /** Postman's own `<ownerId>-<id>`, which push strips before sending the item back. */
  uid?: string;
  /** The item's name. */
  name?: string;
  /** The description: a plain string or a `{ content, type }` object. */
  description?: JsonValue;
  /** Variables scoped to the item. */
  variable?: IPostmanVariable[];
  /** The item's scripts, which the team owns on a request (design 2, §6). */
  event?: IPostmanEvent[];
  /** The folder's children; absent on a request. */
  item?: IPostmanRemoteItem[];
  /** The request; absent on a folder. */
  request?: IPostmanRemoteRequest;
  /** The saved examples; a name the generated file does not hold is the team's (design 2, §6). */
  response?: IPostmanRemoteResponse[];
  /** The auth of the folder or request. */
  auth?: IPostmanAuth | null;
  /** Overrides of how the request is sent. */
  protocolProfileBehavior?: JsonValue;
}

/**
 * The `collection` of `GET /collections/{id}` narrowed to what push's merge reads (design 2, §5.1 step 3, §6).
 *
 * @remarks
 * Ajv does not strip what the schema does not name, so every other field stays on the parsed object.
 */
export interface IPostmanRemoteCollection {
  /** The collection's identity. */
  info: IPostmanRemoteInfo;
  /** The folders and requests, in order. */
  item: IPostmanRemoteItem[];
  /** The collection's scripts, which the team owns. */
  event?: IPostmanEvent[];
  /** The collection's variables: every one the generated file does not hold is the team's. */
  variable?: IPostmanVariable[];
  /** The auth every request inherits. */
  auth?: IPostmanAuth | null;
}
