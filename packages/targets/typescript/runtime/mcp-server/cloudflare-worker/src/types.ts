import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';

import type { MethodEntry, Readme } from '../../src/docs-search';
import type { EndpointToolFile } from '../../src/endpoint-tools';

/** One field of the page on which a user signs in: an option of the API client. */
export interface ClientProperty {
  /** The option it fills. */
  key: string;
  label: string;
  description: string | null;
  /** A `password` is not shown while it is typed. */
  type: 'string' | 'password';
  isRequired: boolean;
}

/** How a user signs in at the API's own authorization server, with an app that is registered there. */
export interface AuthorizationFlow {
  authorizationUrl: string;
  tokenUrl: string;
  scopes: readonly string[];
  /** The option of the API client that takes the token. */
  option: string;
}

/** What this Worker was generated with. */
export interface ServerConfig {
  /** The version of the MCP server's package. */
  version: string;
  /** What a user types to sign in. Empty with an authorization flow. */
  clientProperties: readonly ClientProperty[];
  authorizationFlow: AuthorizationFlow | null;
  /** What `search_docs` looks through. */
  methods: readonly MethodEntry[];
  readmes: readonly Readme[];
  /** One tool for each method of the API. */
  endpointTools: EndpointToolFile;
}

/** The bindings and the secrets of this Worker. */
export interface Env {
  /** Holds what the OAuth provider stores: clients, grants and tokens. */
  OAUTH_KV: KVNamespace;
  /** Put here by the OAuth provider. */
  OAUTH_PROVIDER: OAuthHelpers;
  /** The app that is registered at the API's authorization server. */
  OAUTH_CLIENT_ID?: string;
  OAUTH_CLIENT_SECRET?: string;
}

/** A token of the API's own authorization server. It never leaves this Worker, but for the API. */
export interface ApiToken {
  accessToken: string;
  refreshToken: string | null;
  /** When it ends, in milliseconds since 1970; `null` when the authorization server does not say. */
  expiresAt: number | null;
}

/** What a sign-in keeps. The OAuth provider encrypts it with the token it issues, so only the holder's requests read it. */
export interface SignIn {
  /** A random name of this sign-in, which says nothing of the user. */
  userId: string;
  /** The options of the API client that the user gave, by name. */
  options: Record<string, string>;
  /** The API's token, after an authorization flow. */
  apiToken: ApiToken | null;
}
