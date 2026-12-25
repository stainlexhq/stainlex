import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { EnvService } from '@stainlex/core';

import { planDocsSiteSeed, writeDocsSiteInstallFiles } from '../../tools/seed-docs-site-cache.mjs';

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
const spikeDirectory = join(repositoryRoot, 'test/fixtures/docs/spike');
const environment = new EnvService().resolveProcessEnvironment();
// The copy of the environment is case-sensitive, and Windows reports its variable names in any case.
const storeDirectory = Object.entries(environment).find(
  ([name]) => name.toLowerCase() === 'pnpm_config_store_dir',
)?.[1];

const run = promisify(execFile);

/**
 * The variables Vitest sets in its own process (`BASE_URL` is `/`). A child build must not inherit them: Astro
 * reads `BASE_URL` before its `base` option, so the spike would build under `/` instead of `/docs`.
 */
const vitestVariableNames = ['BASE_URL', 'DEV', 'MODE', 'PROD', 'SSR'];
const buildEnvironment = Object.fromEntries(
  Object.entries(environment).filter(([name]) => !vitestVariableNames.includes(name)),
);

/** Reads every file below a directory, as text, keyed by its path relative to it. */
function readTextTree(directory: string, prefix = ''): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(join(directory, prefix), { withFileTypes: true })) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      readTextTree(directory, relative).forEach((text, path) => files.set(path, text));
    } else if (/\.(html|json)$/u.test(entry.name)) {
      files.set(relative, readFileSync(join(directory, relative), 'utf8'));
    }
  }
  return files;
}

describe('the spike docs site (M20 task 1541)', () => {
  it.skipIf(storeDirectory === undefined)(
    'builds the spike site offline from the seeded cache',
    async () => {
      const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-docs-spike-'));
      const requests: string[] = [];
      const denyAllProxy = createServer((request, response) => {
        requests.push(request.url ?? '');
        response.writeHead(403).end();
      });
      denyAllProxy.on('connect', (request, socket) => {
        requests.push(request.url ?? '');
        socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      });
      await new Promise<void>((resolve) => denyAllProxy.listen(0, '127.0.0.1', resolve));
      try {
        const proxyUrl = `http://127.0.0.1:${String((denyAllProxy.address() as AddressInfo).port)}`;
        const plan = planDocsSiteSeed(repositoryRoot, scratchRoot);
        cpSync(spikeDirectory, scratchRoot, { recursive: true });
        writeDocsSiteInstallFiles(plan);
        const shell = process.platform === 'win32';
        await run('pnpm', [...plan.installCommand.args, '--offline'], {
          cwd: scratchRoot,
          env: environment,
          shell,
        });
        expect(existsSync(join(scratchRoot, 'node_modules/sharp'))).toBe(false);
        await run('pnpm', ['exec', 'astro', 'build'], {
          cwd: scratchRoot,
          shell,
          env: {
            ...buildEnvironment,
            ASTRO_TELEMETRY_DISABLED: '1',
            NODE_USE_ENV_PROXY: '1',
            HTTP_PROXY: proxyUrl,
            HTTPS_PROXY: proxyUrl,
            ALL_PROXY: proxyUrl,
            NO_PROXY: '',
          },
        });
        const site = readTextTree(join(scratchRoot, 'dist'));
        const petsPage = site.get('api/pets/index.html') ?? '';
        expect(petsPage).toMatch(/<p id="base"[^>]*>\/docs<\/p>/u);
        expect(petsPage).toContain('A user guide body that a route reads from the collection.');
        expect(petsPage).toContain('data-pagefind-filter="language[data-language]"');
        expect(petsPage).toContain('href="/docs/api/pets/"');
        expect(petsPage).toContain('>API<');
        const filterFiles = readdirSync(join(scratchRoot, 'dist/pagefind/filter'));
        const filterText = filterFiles
          .map((name) =>
            gunzipSync(readFileSync(join(scratchRoot, 'dist/pagefind/filter', name))).toString(
              'latin1',
            ),
          )
          .join('');
        expect(filterText).toContain('language');
        expect(filterText).toContain('typescript');
        expect(requests).toEqual([]);
      } finally {
        denyAllProxy.close();
        rmSync(scratchRoot, { recursive: true, force: true });
      }
    },
    600_000,
  );
});
