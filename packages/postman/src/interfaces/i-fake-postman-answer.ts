import type { IPostmanCollection } from './i-postman-collection.js';
import type { IPostmanInfo } from './i-postman-info.js';

/** What a fake Postman API answers (spec support): a collection, a collection's identity, or an error. */
export type TFakePostmanAnswer =
  IFakePostmanReadAnswer | IFakePostmanIdentityAnswer | IFakePostmanErrorAnswer;

/** The answer of `GET /collections/{uid}`. */
export interface IFakePostmanReadAnswer {
  /** The stored collection. */
  collection: IFakePostmanReadCollection;
}

/** The answer of `PUT /collections/{uid}` and `POST /collections`. */
export interface IFakePostmanIdentityAnswer {
  /** The collection's identity. */
  collection: IFakePostmanCollectionIdentity;
}

/** Postman's error answer, `{ error: { name, message } }`. */
export interface IFakePostmanErrorAnswer {
  /** What went wrong. */
  error: IFakePostmanErrorDetail;
}

/** A collection as `GET` returns it: the stored one, its `info` carrying the UID. */
export interface IFakePostmanReadCollection extends Omit<IPostmanCollection, 'info'> {
  /** The collection's identity, with its UID. */
  info: IPostmanInfo & { uid: string };
}

/** What `PUT` and `POST` answer about a collection. */
export interface IFakePostmanCollectionIdentity {
  /** The collection's ID inside its owner's scope. */
  id: string;
  /** The collection's name. */
  name: string;
  /** The collection's UID, `<ownerId>-<id>`. */
  uid: string;
}

/** The `error` of a Postman failure answer. */
export interface IFakePostmanErrorDetail {
  /** Postman's error name, such as `rateLimited`. */
  name: string;
  /** Postman's message. */
  message: string;
}
