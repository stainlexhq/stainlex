import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { describe, expect, it, vi } from 'vitest';

import { buildAcmeTargetInputs } from '../../packages/core/src/services/acme-model.spec-support.js';
import { buildDocsSite } from '../../packages/core/src/services/docs-target.spec-support.js';
import { planDocsSiteSeed } from '../../tools/seed-docs-site-cache.mjs';
import { environment } from './docs-site-e2e-support.ts';

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
const run = promisify(execFile);

/** Reads a variable whatever the case Windows reports its name in. */
const hasVariable = (name: string): boolean =>
  Object.keys(environment).some((key) => key.toLowerCase() === name);

/**
 * What the user's own `npm run build` sees: nothing Vitest set (`BASE_URL` would replace Astro's `base`),
 * and neither `CI` nor a telemetry switch, so only the site's own config can turn telemetry off.
 */
const strippedVariables = ['BASE_URL', 'DEV', 'MODE', 'PROD', 'SSR', 'CI'];
const userEnvironment = Object.fromEntries(
  Object.entries(environment).filter(
    ([name]) => !strippedVariables.includes(name) && !name.includes('TELEMETRY'),
  ),
);

// The site needs the runtime of tasks 1548 and 1550; until it lands there is nothing to build.
const hasRuntime = existsSync(join(repositoryRoot, 'packages/targets/docs/runtime/index.ts'));
const isSeeded = hasVariable('pnpm_config_store_dir');

describe('the docs scaffold (M20 task 1552)', () => {
  // A local run without the seeded store skips; in CI a missing store fails the install instead.
  it.skipIf(!hasRuntime || (!isSeeded && !hasVariable('ci')))(
    'gives targets.docs alone a site that builds as the scaffold is, with no request made',
    async () => {
      // The real path: Astro does not build a site under a Windows short name (`RUNNER~1`).
      const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'stainlex-docs-scaffold-')));
      const sitePath = join(root, 'docs');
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
        const outcome = await buildDocsSite(
          await buildAcmeTargetInputs(),
          sitePath,
          new DiagnosticCollector(diagnosticCatalogue),
        );
        expect(outcome).toMatchObject({ failedTargets: [], error: null });
        // What the scaffold wrote and nothing else, installed from the seed: frozen, so the two must agree.
        const { lockfile } = planDocsSiteSeed(repositoryRoot, sitePath);
        copyFileSync(lockfile, join(sitePath, 'pnpm-lock.yaml'));
        const shell = process.platform === 'win32';
        await run('pnpm', ['install', '--frozen-lockfile', '--offline'], {
          cwd: sitePath,
          env: environment,
          shell,
        });
        const proxyUrl = `http://127.0.0.1:${String((denyAllProxy.address() as AddressInfo).port)}`;
        const proxiedEnvironment = {
          ...userEnvironment,
          NODE_USE_ENV_PROXY: '1',
          HTTP_PROXY: proxyUrl,
          HTTPS_PROXY: proxyUrl,
          ALL_PROXY: proxyUrl,
          NO_PROXY: '',
        };
        // Positive control: a request made in this environment reaches the proxy.
        await run(
          process.execPath,
          ['-e', "fetch('http://control.invalid/').catch(() => undefined)"],
          { env: proxiedEnvironment },
        );
        expect(requests).toHaveLength(1);

        await run('pnpm', ['run', 'build'], {
          cwd: sitePath,
          env: proxiedEnvironment,
          shell,
          maxBuffer: 64 * 1024 * 1024,
        });

        expect(requests).toHaveLength(1);
        const homePage = readFileSync(join(sitePath, 'dist/index.html'), 'utf8');
        expect(homePage).toContain('<title>acme');
        expect(homePage).toContain('href="/api/"');
        expect(existsSync(join(sitePath, 'dist/api/index.html'))).toBe(true);

        // The build's own check (task 1553) of the site: the frozen install, the build and verify.mjs.
        rmSync(join(sitePath, 'dist'), { recursive: true });
        for (const name of ['BASE_URL', 'DEV', 'MODE', 'PROD', 'SSR']) {
          vi.stubEnv(name, undefined);
        }
        const collector = new DiagnosticCollector(diagnosticCatalogue);
        const checked = await buildDocsSite(await buildAcmeTargetInputs(), sitePath, collector, {
          isOffline: true,
        });
        // A machine without PowerShell 7 gets one Note.
        expect(collector.list().filter(({ code }) => code !== 'Toolchain/NotFound')).toEqual([]);
        expect(checked).toMatchObject({
          writtenTargets: [{ hasCheckCommands: true, uncheckedReason: null }],
          failedTargets: [],
          error: null,
        });
        expect(existsSync(join(sitePath, 'dist/api/index.html'))).toBe(true);
      } finally {
        vi.unstubAllEnvs();
        await new Promise((resolve) => denyAllProxy.close(resolve));
        rmSync(root, { recursive: true, force: true });
      }
    },
    900_000,
  );
});
