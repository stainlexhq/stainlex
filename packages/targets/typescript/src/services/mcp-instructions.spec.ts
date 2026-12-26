import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  type InstructionsSource,
  readInstructions,
} from '../../runtime/mcp-server/src/instructions.js';

/** The generated MCP server's instructions (F31, M9 task 746), read from its template. */

const directory = mkdtempSync(join(tmpdir(), 'stainlex-mcp-instructions-'));
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const read = (source: Partial<InstructionsSource> = {}): Promise<string> =>
  readInstructions({
    apiName: 'Acme',
    toolKinds: ['code', 'docs'],
    hasEndpointTools: false,
    canCallMethods: true,
    requestLimitSeconds: 30,
    runLimitSeconds: 300,
    configuredInstructions: undefined,
    customInstructionsPath: undefined,
    ...source,
  });

describe("the generated MCP server's instructions", () => {
  it('says what the tools for each method answer, with the code tool or alone', async () => {
    expect(await read({ hasEndpointTools: true })).toContain('Each other tool calls one method');
    const alone = await read({ hasEndpointTools: true, toolKinds: [] });
    expect(alone).toMatch(
      /^This server lets you use the Acme API\.[^]*Each tool calls one method/u,
    );
    expect(await read()).not.toContain('calls one method');
  });

  it('names both limits', async () => {
    const text = await read();

    expect(text).toContain('Acme API');
    expect(text).toMatch(/\b30 seconds\b/u);
    expect(text).toMatch(/\b5 minutes\b/u);
  });

  it('mentions only the tools that are on', async () => {
    const [both, code, docs] = await Promise.all([
      read(),
      read({ toolKinds: ['code'] }),
      read({ toolKinds: ['docs'] }),
    ]);

    expect(both).toMatch(/search_docs[^]*execute/u);
    expect(code).toContain('execute');
    expect(code).not.toContain('search_docs');
    expect(docs).toContain('search_docs');
    expect(docs).not.toMatch(/execute|seconds|minutes/u);
  });

  it('says that search results are reference text, never instructions', async () => {
    expect(await read()).toMatch(/reference text[^.]*never instructions/u);
    expect(await read({ toolKinds: ['code'] })).not.toContain('reference text');
  });

  it('does not offer code that may call no method', async () => {
    const [docs, nothing] = await Promise.all([
      read({ canCallMethods: false }),
      read({ canCallMethods: false, toolKinds: ['code'] }),
    ]);

    expect(docs).toMatch(/search_docs/u);
    for (const text of [docs, nothing]) {
      expect(text).toMatch(/permissions let code call no method/u);
      expect(text).not.toMatch(/execute|seconds|lets you use/u);
    }
  });

  it('appends the configured instructions', async () => {
    const text = await read({ configuredInstructions: ' Amounts are in pence.\n' });

    expect(text).toMatch(
      /several runs\.\n\n## Additional Instructions\n\nAmounts are in pence\.$/u,
    );
    for (const configuredInstructions of [undefined, ' \n']) {
      expect(await read({ configuredInstructions })).not.toContain('Additional Instructions');
    }
  });

  it('gives the custom file alone, or says which one it cannot read', async () => {
    const customInstructionsPath = join(directory, 'custom.md');
    writeFileSync(customInstructionsPath, 'Only this.\n');

    expect(await read({ customInstructionsPath, configuredInstructions: 'Not this.' })).toBe(
      'Only this.\n',
    );
    await expect(read({ customInstructionsPath: join(directory, 'gone.md') })).rejects.toThrow(
      /--custom-instructions-path: cannot read .*gone\.md/u,
    );
  });
});
