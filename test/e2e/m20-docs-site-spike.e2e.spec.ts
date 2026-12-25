import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { planDocsSiteSeed, writeDocsSiteInstallFiles } from '../../tools/seed-docs-site-cache.mjs';
import {
  buildEnvironment,
  environment,
  isCi,
  readTextTree,
  repositoryRoot,
  runFile,
  storeDirectory,
} from './docs-site-e2e-support.ts';

const spikeDirectory = join(repositoryRoot, 'test/fixtures/docs/spike');

const run = runFile;

describe('the spike docs site (M20 task 1541)', () => {
  // A local run without the seeded store skips (seed it with `node tools/seed-docs-site-cache.mjs` and set
  // `pnpm_config_store_dir` and `pnpm_config_cache_dir`). In CI a missing store fails the spec instead.
  it.skipIf(storeDirectory === undefined && !isCi)(
    'builds the spike site offline from the seeded cache',
    async () => {
      if (storeDirectory === undefined) {
        throw new Error(
          'pnpm_config_store_dir is not set: CI must restore the docs site seed (task 1541).',
        );
      }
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
        const proxyAddress = denyAllProxy.address();
        if (proxyAddress === null || typeof proxyAddress === 'string') {
          throw new Error('The deny-all proxy did not bind a TCP port.');
        }
        const proxyUrl = `http://127.0.0.1:${String(proxyAddress.port)}`;
        const offlineEnvironment = {
          ...buildEnvironment,
          ASTRO_TELEMETRY_DISABLED: '1',
          NODE_USE_ENV_PROXY: '1',
          HTTP_PROXY: proxyUrl,
          HTTPS_PROXY: proxyUrl,
          ALL_PROXY: proxyUrl,
          NO_PROXY: '',
        };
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
        // Positive control: under the build's own environment a request reaches the proxy and is refused, so an
        // empty log after the build means the build made no request, not that the proxy was bypassed.
        await run(
          process.execPath,
          ['-e', "fetch('http://control.invalid/').catch(() => undefined)"],
          { env: offlineEnvironment },
        );
        expect(requests).toHaveLength(1);
        await run('pnpm', ['exec', 'astro', 'build'], {
          cwd: scratchRoot,
          shell,
          env: offlineEnvironment,
        });
        expect(requests).toHaveLength(1);
        const site = readTextTree(join(scratchRoot, 'dist'));
        const petsPage = site.get('api/pets/index.html') ?? '';
        expect(petsPage).toMatch(/<p id="base"[^>]*>\/docs<\/p>/u);
        expect(petsPage).toContain('A user guide body that a route reads from the collection.');
        expect(petsPage).toContain('data-pagefind-filter="language[data-language]"');
        expect(petsPage).toContain('href="/docs/api/pets/"');
        expect(petsPage).toMatch(
          /<summary[^>]*><span class="group-label"[^>]*><span class="large"[^>]*>API<\/span>/u,
        );
        expect(petsPage).toMatch(/<a href="\/docs\/api\/pets\/"[^>]*><span[^>]*>Pets<\/span>/u);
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
      } finally {
        denyAllProxy.close();
        rmSync(scratchRoot, { recursive: true, force: true });
      }
    },
    600_000,
  );
});
