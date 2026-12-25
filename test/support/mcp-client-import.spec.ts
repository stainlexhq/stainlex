import { Client } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';

/**
 * The MCP SDK v2 client loads under the repository's Vitest config (M11 task 840, finding 5): its `eventsource`
 * dependency resolves to raw TypeScript under the `source` condition, which only `server.deps.inline` makes loadable.
 */
describe('@modelcontextprotocol/client under Vitest', () => {
  it('imports the client and constructs it', () => {
    const client = new Client({ name: 'stainlex-spec', version: '0.0.0' });

    expect(client.getServerVersion()).toBeUndefined();
  });
});
