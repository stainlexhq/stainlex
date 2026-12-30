import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

/** The two rules that restrict what a status package loads: one sees `import … from`, the other `import()`. */
const importRules = ['no-restricted-imports', 'no-restricted-syntax'];

/**
 * Runs only the import rules, as the repository's ESLint configuration sets them for each path. The project service is
 * off, because the paths linted here are not on disk inside a tsconfig.
 */
const importLinter = new ESLint({
  cwd: repositoryRoot,
  ruleFilter: ({ ruleId }): boolean => importRules.includes(ruleId),
  overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
});

/**
 * Lints one line of code as if it stood in a file of the repository.
 *
 * @param path - the repository-relative path the code is linted as.
 * @param code - the code.
 * @returns the messages of the import rules.
 */
async function lintImportAt(path: string, code: string): Promise<string[]> {
  const results = await importLinter.lintText(`${code}\n`, {
    filePath: `${repositoryRoot}${path}`,
  });
  return results.flatMap(({ messages }) => messages.map(({ message }) => message));
}

describe('what the status packages may import (F50, task 1720)', () => {
  const statusService = 'packages/status/src/services/publish-pass.service.ts';
  const serverService = 'packages/status-server/src/services/tick.service.ts';
  const staticNodeImport = "import { readFile } from 'node:fs/promises';";
  const lazyNodeImport = "export const sqlite = import('node:sqlite');";

  it('refuses a node import in the status package', async () => {
    for (const code of [staticNodeImport, lazyNodeImport]) {
      expect(await lintImportAt(statusService, code)).toEqual([
        expect.stringContaining('packages/status-runners'),
      ]);
    }
  });

  it('refuses a node import in the status-server package', async () => {
    for (const code of [staticNodeImport, lazyNodeImport]) {
      expect(await lintImportAt(serverService, code)).toEqual([
        expect.stringContaining('packages/status-runners'),
      ]);
    }
  });

  it('refuses a status-server import in the status package', async () => {
    const imports = [
      "import { createStatusServerModule } from '@stainlex/status-server';",
      "import { createStatusServerModule } from '../../../status-server/src/index.js';",
      "export const server = import('@stainlex/status-server');",
    ];

    for (const code of imports) {
      const [message, ...others] = await lintImportAt(statusService, code);
      expect(message).toContain('without a server');
      expect(others).toEqual([]);
    }
  });

  it('refuses the status database to every service that does not keep the rule for writes', async () => {
    const portImport = "import type { IStatusDatabase } from '../ports/status-database.port.js';";
    const packageImport = "import type { IStatusDatabase } from '@stainlex/status';";
    const refusal = [expect.stringContaining('IStatusStore')];

    expect(await lintImportAt(statusService, portImport)).toEqual(refusal);
    expect(await lintImportAt(serverService, packageImport)).toEqual(refusal);

    const holder = 'packages/status/src/services/content-write.service.ts';
    expect(await lintImportAt(holder, portImport)).toEqual([]);
    expect(await lintImportAt(holder, staticNodeImport)).toHaveLength(1);
    const storeImport = "import type { IStatusStore } from '@stainlex/status';";
    expect(await lintImportAt(serverService, storeImport)).toEqual([]);
  });

  it('refuses an address given to the logger', async () => {
    const refusal = [expect.stringContaining('No address may reach the log')];
    const adapter = 'packages/status-runners/src/services/smtp.status-mailer.ts';
    const lines = [
      `logLine\`not sent to \${mail.to}\`;`,
      `logLine\`not sent to \${subscriber}\`;`,
      `logLine\`not sent: \${describe(person.email)}\`;`,
      `reportFailure(\`refused \${clientAddress}\`);`,
      'this.options.reportFailure(recipient);',
    ];
    const allowed = `this.reportFailure(logLine\`not sent to \${subscriberId}: \${reason}\`);`;

    for (const path of [statusService, serverService, adapter]) {
      for (const line of lines) {
        expect(await lintImportAt(path, line)).toEqual(refusal);
      }
      expect(await lintImportAt(path, allowed)).toEqual([]);
    }
  });

  it('allows node imports in the adapters and in specs', async () => {
    const allowed = [
      'packages/status-runners/src/services/node.dns-lookup.ts',
      'packages/status/src/services/publish-pass.service.spec.ts',
      'packages/status-server/src/test-support/fake-issuer.spec-support.ts',
    ];

    for (const path of allowed) {
      expect(await lintImportAt(path, staticNodeImport)).toEqual([]);
      expect(await lintImportAt(path, lazyNodeImport)).toEqual([]);
    }
  });
});
