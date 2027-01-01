import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EnvService, type IChildProcessOutcome, ToolchainService } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { createScratchSdk } from '../../packages/release/src/services/npm-registry-stubs.spec-support.js';
import { ToolchainKind } from '../../packages/writer-kit/src/index.js';
import { startFakeJsrRegistry } from '../support/fake-jsr-registry.mts';
import type { IFakeJsrRegistry } from '../support/interfaces/i-registry-fakes.js';
import { resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import { buildAcmeSdk } from './m6-f39-publishing-support.js';

/**
 * Publishing to JSR (F39), end to end: the built CLI writes the acme SDK with `publish.jsr`, and its own
 * `bin/publish-jsr` runs the real Deno against a fake JSR on this machine.
 *
 * UNCONFIRMED, and so not asserted: that jsr.io behaves as the fake does, and trusted publishing, for which Deno asks
 * GitHub and Sigstore.
 */
const scratchRoot = resolveSuiteScratchRoot('m6-f39-publishing-jsr');
const fakeToken = 'jsr_FAKE_TOKEN_FOR_THE_LOCAL_REGISTRY';
const toPosix = (path: string): string => path.replaceAll('\\', '/');

describe('publishing to JSR (F39)', () => {
  let sdk = '';
  let registry: IFakeJsrRegistry;

  /**
   * Runs the SDK's `bin/publish-jsr` at a version, with `npx` giving the seeded Deno.
   *
   * @param version - the version its `package.json` names.
   * @param token - `JSR_TOKEN`, or `null` for none.
   */
  async function publish(version: string, token: string | null): Promise<IChildProcessOutcome> {
    const scratch = createScratchSdk('', version);
    try {
      const release = join(scratch, 'sdk');
      cpSync(sdk, release, { recursive: true });
      const manifest = JSON.parse(readFileSync(join(sdk, 'package.json'), 'utf8')) as object;
      writeFileSync(join(release, 'package.json'), JSON.stringify({ ...manifest, version }));
      const deno = new ToolchainService(new EnvService()).resolve(ToolchainKind.deno);
      writeFileSync(
        join(scratch, 'stubs/npx'),
        `#!/usr/bin/env bash\n[[ "$1" == "--yes" && "$2" == deno@* ]] || exit 9\nshift 2\nexec '${toPosix(deno)}' "$@"\n`,
        { mode: 0o755 },
      );
      writeFileSync(
        join(scratch, 'stubs/node'),
        `#!/usr/bin/env bash\nexec '${toPosix(process.execPath)}' "$@"\n`,
        { mode: 0o755 },
      );
      const launcherPath = toPosix(join(scratch, 'launch'));
      writeFileSync(
        launcherPath,
        [
          'unset JSR_TOKEN ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL GITHUB_ACTIONS',
          ...(token === null ? [] : [`export JSR_TOKEN='${token}'`]),
          `export JSR_URL='${registry.origin}/' DENO_NO_UPDATE_CHECK=1 NO_COLOR=1`,
          `export DENO_DIR='${toPosix(join(scratchRoot, 'deno-dir'))}'`,
          `stubs='${toPosix(join(scratch, 'stubs'))}'`,
          'if command -v cygpath > /dev/null; then stubs="$(cygpath -u "$stubs")"; fi',
          'PATH="$stubs:/usr/bin:/bin" exec bash ./bin/publish-jsr',
          '',
        ].join('\n'),
      );
      return await runTool('bash', [launcherPath], release);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    registry = await startFakeJsrRegistry();
    sdk = await buildAcmeSdk(
      scratchRoot,
      'jsr',
      "{ jsr: { package_name: '@acme/sdk', use_access_token: true } }",
      null,
    );
  }, testTimeoutMs);

  afterAll(async () => {
    await registry.stop();
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it(
    'publishes the source at the version of package.json, and skips a version JSR has',
    async () => {
      const first = await publish('1.2.0', fakeToken);
      const second = await publish('1.2.0', fakeToken);

      expect(first.exitCode, first.output).toBe(0);
      expect(second.exitCode, second.output).toBe(0);
      expect(second.output).toContain('already published');
      expect(registry.versions.map(({ name, version }) => `${name}@${version}`)).toEqual([
        '@acme/sdk@1.2.0',
      ]);
      const files = registry.versions[0]?.files ?? new Map<string, string>();
      expect(JSON.parse(files.get('jsr.json') ?? '')).toMatchObject({
        name: '@acme/sdk',
        version: '1.2.0',
        exports: './src/index.ts',
      });
      // JSR resolves no import without its extension, which the SDK's source leaves out.
      expect(files.get('src/index.ts')).toMatch(/from ['"]\.\/client\.ts['"]/u);
      expect([...files.keys()].filter((path) => !path.startsWith('src/')).sort()).toEqual([
        'LICENSE',
        'README.md',
        'jsr.json',
      ]);
      const uploads = registry.requests.filter(({ method }) => method === 'POST');
      expect(uploads.map(({ authorization }) => authorization)).toEqual([`Bearer ${fakeToken}`]);
      expect(first.output + second.output).not.toContain(fakeToken);
    },
    testTimeoutMs,
  );

  it(
    'asks nothing of JSR without a token or the id-token permission, and names the token',
    async () => {
      const requestCount = registry.requests.length;
      const { exitCode, output } = await publish('1.3.0', null);

      expect(exitCode).toBe(1);
      expect(output).toContain('JSR_TOKEN');
      expect(registry.requests).toHaveLength(requestCount);
    },
    testTimeoutMs,
  );

  it('writes the workflow and has the release doctor check the token', () => {
    const workflow = readFileSync(join(sdk, '.github/workflows/publish-jsr.yml'), 'utf8');

    expect(parse(workflow)).toMatchObject({
      on: { workflow_dispatch: null, release: { types: ['published'] } },
      jobs: { publish: { permissions: { contents: 'read' } } },
    });
    expect(workflow).toContain(`JSR_TOKEN: \${{ secrets.JSR_TOKEN }}`);
    expect(readFileSync(join(sdk, 'bin/check-release-environment'), 'utf8')).toContain('JSR_TOKEN');
  });
});
