import { describe, expect, it } from 'vitest';

import { mcpNoBearerMessage } from '../constants/mcp-no-bearer-message.constant.js';
import { prepareOAuthResource } from '../../runtime/mcp-server/src/oauth-resource.js';

/** The OAuth metadata of the generated MCP server, read from the template (F31, M9 task 752; RFC 9728). */

const settings = { authorizationServers: ['https://auth.acme.example'], scopesSupported: null };

describe('prepareOAuthResource', () => {
  it('describes the server under its public address', () => {
    const resource = prepareOAuthResource(settings, 'https://mcp.acme.example', 'token');

    expect(resource.metadataUrl).toBe(
      'https://mcp.acme.example/.well-known/oauth-protected-resource',
    );
    expect(resource.paths).toEqual(['/.well-known/oauth-protected-resource']);
    expect(JSON.parse(resource.document)).toEqual({
      resource: 'https://mcp.acme.example',
      authorization_servers: ['https://auth.acme.example'],
      bearer_methods_supported: ['header'],
    });
  });

  it('puts the path of the address after the well-known one, as RFC 9728 does', () => {
    const { metadataUrl, paths, document } = prepareOAuthResource(
      { ...settings, scopesSupported: ['read'] },
      'https://acme.example/mcp',
      'token',
    );

    expect(metadataUrl).toBe('https://acme.example/.well-known/oauth-protected-resource/mcp');
    expect(paths).toEqual([
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
    ]);
    expect(JSON.parse(document)).toMatchObject({
      resource: 'https://acme.example/mcp',
      scopes_supported: ['read'],
    });
  });

  it('says what is missing', () => {
    expect(() => prepareOAuthResource(settings, undefined, 'token')).toThrow(/--public-url/u);
    expect(() =>
      prepareOAuthResource({ ...settings, authorizationServers: [] }, 'https://a.example', 'token'),
    ).toThrow(/authorization_servers/u);
  });

  it('stops for an API that takes no bearer token, with the words of the build', () => {
    expect(() => prepareOAuthResource(settings, 'https://mcp.acme.example', null)).toThrow(
      mcpNoBearerMessage,
    );
  });
});
