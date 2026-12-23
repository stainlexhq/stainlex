import type { IPostmanVariable } from './i-postman-variable.js';

/** The auth types the v2.1 schema names. */
export type TPostmanAuthType =
  | 'apikey'
  | 'awsv4'
  | 'basic'
  | 'bearer'
  | 'digest'
  | 'edgegrid'
  | 'hawk'
  | 'noauth'
  | 'oauth1'
  | 'oauth2'
  | 'ntlm';

/**
 * The auth of a collection, folder or request (v2.1 schema, `auth`): the `type` and, under the key of that name, its
 * parameters as key and value entries.
 */
export interface IPostmanAuth {
  /** Which scheme applies. */
  type: TPostmanAuthType;
  /** Parameters of `apikey`. */
  apikey?: IPostmanVariable[];
  /** Parameters of `awsv4`. */
  awsv4?: IPostmanVariable[];
  /** Parameters of `basic`. */
  basic?: IPostmanVariable[];
  /** Parameters of `bearer`. */
  bearer?: IPostmanVariable[];
  /** Parameters of `digest`. */
  digest?: IPostmanVariable[];
  /** Parameters of `edgegrid`. */
  edgegrid?: IPostmanVariable[];
  /** Parameters of `hawk`. */
  hawk?: IPostmanVariable[];
  /** Parameters of `noauth`. */
  noauth?: IPostmanVariable[];
  /** Parameters of `oauth1`. */
  oauth1?: IPostmanVariable[];
  /** Parameters of `oauth2`. */
  oauth2?: IPostmanVariable[];
  /** Parameters of `ntlm`. */
  ntlm?: IPostmanVariable[];
}
