// File generated from our OpenAPI spec by stainlex 0.0.0-test.

import type { AuthorizationOptions, ClientOption } from './caller';
import type { SettingsHeaders } from './http-refusal';
import type { OAuthSettings } from './oauth-resource';
import type { ToolKind } from './tool-selection';

export { Spotify as ApiClient } from 'spotify';

/** The tools the server was generated with. */
export const generatedTools: readonly ToolKind[] = ['code', 'docs'];

/** What the server calls the API when it tells a model about it. */
export const apiName = 'Spotify';

/** What it tells the model besides. */
export const configuredInstructions: string | undefined = undefined;

/** The headers the API client adds to every request. */
export const clientHeaders: Record<string, string> = { 'X-Stainless-MCP': 'true' };

/** The environment variables the API client reads its options from. */
export const clientVariables: readonly string[] = ['SPOTIFY_ACCESS_TOKEN', 'SPOTIFY_BASE_URL'];

/** Those of them it cannot be created without. */
export const requiredVariables: readonly string[] = [];

/** The options it cannot be created without that no environment variable gives. */
export const unsuppliedOptions: readonly string[] = [];

/** What the API's credentials are called, for the log to take their values out. */
export const credentialNames: readonly string[] = ['accessToken', 'SPOTIFY_ACCESS_TOKEN'];

/** The options of the API client, and what an HTTP caller can do with each. */
export const clientOptions: readonly ClientOption[] = [
  {
    name: 'accessToken',
    variable: 'SPOTIFY_ACCESS_TOKEN',
    callerHeader: 'x-spotify-access-token',
    sentHeader: null,
    isCredential: true,
    isRequired: false,
    callerVariable: 'taken',
  },
];

/** The options an HTTP caller's `Authorization` header fills. */
export const authorizationOptions: AuthorizationOptions = { bearer: 'accessToken', basic: null };

/** The headers in which an HTTP caller gives settings. */
export const settingsHeaders: SettingsHeaders = {
  environment: 'x-stainless-mcp-client-envs',
  permissions: 'x-stainless-mcp-client-permissions',
};

/** Where an HTTP caller signs in, when the server describes that. */
export const oauthSettings: OAuthSettings | null = {
  authorizationServers: ['https://accounts.spotify.com'],
  scopesSupported: ['user-read-private', 'user-top-read'],
};

/** Whether users sign in through the server itself, which only the Cloudflare Worker does. */
export const isAuthorizationFlowConfigured: boolean = true;
