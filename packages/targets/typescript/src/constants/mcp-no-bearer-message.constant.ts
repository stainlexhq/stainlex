/**
 * Why `oauth_resource_metadata` cannot work for an API that takes no bearer token from a caller (F31, M9 task 752). The
 * generated server says the same when it is started (`noBearerMessage` of `runtime/mcp-server/src/oauth-resource.ts`); a
 * spec holds the two to one text.
 */
export const mcpNoBearerMessage =
  'With oauth_resource_metadata a caller signs in and then sends a bearer token, but no security scheme of this API takes one from a caller. An OAuth2 scheme with a clientCredentials flow does not, because the SDK fetches that token itself. Add an HTTP bearer scheme, or take oauth_resource_metadata out.';
