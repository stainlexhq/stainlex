/** Where the users of the API sign in, as the server was generated with. */
export interface OAuthSettings {
  /** The URLs of the authorization servers. */
  authorizationServers: readonly string[];
  /** The scopes a client can ask for, when they are listed. */
  scopesSupported: readonly string[] | null;
}

/** How this server describes itself to a client that has to sign in (RFC 9728). */
export interface OAuthResource {
  /** The address of the description, which a request without a credential is told. */
  metadataUrl: string;
  /** The paths it is served at. */
  paths: readonly string[];
  /** The description, as JSON. */
  document: string;
}

const wellKnownPath = '/.well-known/oauth-protected-resource';

/**
 * Prepares the description of this server.
 *
 * Its address comes from the operator and never from a request: a client sends its token to the address it reads here.
 *
 * @throws Error saying what is missing.
 */
export function prepareOAuthResource(
  { authorizationServers, scopesSupported }: OAuthSettings,
  publicUrl: string | undefined,
): OAuthResource {
  if (publicUrl === undefined) {
    throw new Error(
      '--public-url: give the address clients reach this server at, such as https://mcp.example.com. Clients that sign in with OAuth need it.',
    );
  }
  if (authorizationServers.length === 0) {
    throw new Error(
      'This server was generated with oauth_resource_metadata but no authorization_servers, so nobody could sign in. Add one to the configuration and generate the server again, or use --transport=stdio.',
    );
  }
  const { origin, pathname } = new URL(publicUrl);
  const path = `${wellKnownPath}${pathname.replace(/\/+$/, '')}`;
  return {
    metadataUrl: `${origin}${path}`,
    // A proxy may take away the path of the address, or not.
    paths: [...new Set([wellKnownPath, path])],
    document: JSON.stringify({
      resource: publicUrl,
      authorization_servers: authorizationServers,
      bearer_methods_supported: ['header'],
      ...(scopesSupported === null ? {} : { scopes_supported: scopesSupported }),
    }),
  };
}
