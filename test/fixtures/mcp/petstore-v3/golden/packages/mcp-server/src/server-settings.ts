// File generated from our OpenAPI spec by stainlex 0.0.0-test.

import type { AuthorizationOptions, ClientOption } from './caller';
import type { SettingsHeaders } from './http-refusal';
import type { OAuthSettings } from './oauth-resource';
import type { ToolKind } from './tool-selection';

export { Petstore as ApiClient } from 'petstore';

/** The tools the server was generated with. */
export const generatedTools: readonly ToolKind[] = ['code', 'docs'];

/** What the server calls the API when it tells a model about it. */
export const apiName = 'Petstore';

/** What it tells the model besides. */
export const configuredInstructions: string | undefined = undefined;

/** The headers the API client adds to every request. */
export const clientHeaders: Record<string, string> = { 'X-Stainless-MCP': 'true' };

/** The environment variables the API client reads its options from. */
export const clientVariables: readonly string[] = [
  'PETSTORE_API_KEY',
  'PETSTORE_OAUTH_TOKEN',
  'PETSTORE_BASE_URL',
];

/** Those of them it cannot be created without. */
export const requiredVariables: readonly string[] = [];

/** The options it cannot be created without that no environment variable gives. */
export const unsuppliedOptions: readonly string[] = [];

/** What the API's credentials are called, for the log to take their values out. */
export const credentialNames: readonly string[] = [
  'apiKey',
  'petstoreAuthValue',
  'PETSTORE_API_KEY',
  'PETSTORE_OAUTH_TOKEN',
  'api_key',
];

/** The options of the API client, and what an HTTP caller can do with each. */
export const clientOptions: readonly ClientOption[] = [
  {
    name: 'apiKey',
    variable: 'PETSTORE_API_KEY',
    callerHeader: 'x-petstore-api-key',
    sentHeader: null,
    isCredential: true,
    isRequired: false,
    callerVariable: 'taken',
  },
  {
    name: 'petstoreAuthValue',
    variable: 'PETSTORE_OAUTH_TOKEN',
    callerHeader: 'x-petstore-petstore-auth-value',
    sentHeader: null,
    isCredential: true,
    isRequired: false,
    callerVariable: 'taken',
  },
];

/** The options an HTTP caller's `Authorization` header fills. */
export const authorizationOptions: AuthorizationOptions = { bearer: 'petstoreAuthValue', basic: null };

/** The headers in which an HTTP caller gives settings. */
export const settingsHeaders: SettingsHeaders = {
  environment: 'x-stainless-mcp-client-envs',
  permissions: 'x-stainless-mcp-client-permissions',
};

/** Where an HTTP caller signs in, when the server describes that. */
export const oauthSettings: OAuthSettings | null = null;

/** Whether users sign in through the server itself, which only the Cloudflare Worker does. */
export const isAuthorizationFlowConfigured: boolean = false;
