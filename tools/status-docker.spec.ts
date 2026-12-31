import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

import {
  statusDefaultAdminPort,
  statusDefaultSubscriberPort,
  statusDefaultStatePath,
} from '../apps/cli/src/constants/status-command-defaults.constant.ts';
import { localTryUrls } from '../packages/status/src/constants/status-init-files.constant.ts';
import {
  listBaseImages,
  listContextSources,
  readInstructions,
  readRepositoryFile,
} from './lib/dockerfile-text.ts';

const instructions = readInstructions(readRepositoryFile('docker/status/Dockerfile'));

/** The runtime stage's instructions: from the last `FROM` to the end. */
const runtimeStage = instructions.slice(instructions.lastIndexOf('\nFROM '));

/** The file that `status init` fills in: what the people who use the image start it with. */
const composeTemplate = readRepositoryFile('packages/status/templates/compose.yml');

const healthcheckPath = join(import.meta.dirname, '../docker/status/healthcheck.mjs');

/**
 * Runs the health script on an address.
 *
 * @param address - the address it asks.
 * @returns its exit code.
 */
async function runHealthcheck(address: string): Promise<number> {
  return promisify(execFile)(process.execPath, [healthcheckPath, address]).then(
    () => 0,
    (failure: { code: number }) => failure.code,
  );
}

describe('the status page image files (F50, task 1773)', () => {
  it('pins the base image by digest', () => {
    const baseImages = listBaseImages(instructions);
    expect(baseImages).toHaveLength(2);
    expect(baseImages[0]).toMatch(/^node:26\.\d+\.\d+-bookworm-slim@sha256:[0-9a-f]{64}$/u);
    expect(baseImages[1]).toBe(baseImages[0]);
    expect(readRepositoryFile('.github/dependabot.yml')).toMatch(/^\s+- \/docker\/status$/mu);
  });

  it('runs as a user that is not root', () => {
    expect(instructions.match(/^USER .*$/gmu)).toEqual(['USER node']);
    expect(instructions).toContain('install -d -m 1777 /image/state /image/work');
  });

  it('installs the released package at the versions it was tested with, and copies no checkout', () => {
    expect(instructions).toContain('npm ci --omit=dev --ignore-scripts');
    expect(new Set(listContextSources(instructions))).toEqual(
      new Set(['stainlex-cli.tgz', 'healthcheck.mjs']),
    );
    expect(readRepositoryFile('.gitignore')).toMatch(/^docker\/status\/\*\.tgz$/mu);
  });

  it('installs for the processor it is built for, and runs nothing on it', () => {
    expect(instructions).toMatch(/^FROM --platform=\$BUILDPLATFORM \S+ AS install$/mu);
    expect(instructions).toMatch(/npm ci [^\n]*--cpu="\$\(test "\$TARGETARCH" = amd64/u);
    expect(runtimeStage).toMatch(/^\nFROM node:/u);
    expect(runtimeStage).not.toMatch(/^RUN /mu);
  });

  it('is what the compose file of status init starts', () => {
    expect(runtimeStage).toMatch(/^ENTRYPOINT \["stainlex", "status"\]$/mu);
    expect(composeTemplate).toContain(
      "image: ghcr.io/stainlexhq/stainlex-status:__STAINLEX_IMAGE_VERSION__\n    command: ['serve']",
    );
    expect(runtimeStage).toMatch(/^WORKDIR \/work$/mu);
    expect(composeTemplate).toContain('./status.yml:/work/status.yml:ro');
    expect(runtimeStage).toMatch(/^VOLUME \/state$/mu);
    expect(composeTemplate).toContain('status-state:/state');
    expect(statusDefaultStatePath).toMatch(/^\/state\//u);
    expect(runtimeStage).toContain(
      `EXPOSE ${String(statusDefaultAdminPort)} ${String(statusDefaultSubscriberPort)}\n`,
    );
  });

  it('limits the heap and what the allocator keeps, for a budget of 256 MB', () => {
    expect(runtimeStage).toContain(
      'NODE_OPTIONS="--max-old-space-size=128 --max-semi-space-size=4"',
    );
    expect(runtimeStage).toMatch(/^\s+MALLOC_ARENA_MAX=2 /mu);
    expect(runtimeStage).toMatch(/^\s+MALLOC_TRIM_THRESHOLD_=131072 /mu);
  });

  it('bakes no secret into the image', () => {
    expect(instructions).not.toMatch(
      /\b(ENV|ARG)\b[^\n]*(WEBHOOK|TOKEN|SECRET|PASSWORD|KEY)|\.env\b|\.npmrc/iu,
    );
  });
});

describe('the health check of the status page image', () => {
  it('asks the admin on its own port, each second while it starts', () => {
    expect(runtimeStage).toMatch(
      /^HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=1s --retries=3 CMD \["node", "\/opt\/stainlex\/healthcheck\.mjs"\]$/mu,
    );
    expect(readRepositoryFile('docker/status/healthcheck.mjs')).toContain(
      `'http://127.0.0.1:${String(statusDefaultAdminPort)}/healthz'`,
    );
  });

  it('is healthy on a 200, and on nothing else', async () => {
    const admin = createServer((request, response) => {
      response.writeHead(request.url === '/healthy' ? 200 : 503).end();
    });
    await new Promise<void>((resolve) => {
      admin.listen(0, '127.0.0.1', resolve);
    });
    const { port } = admin.address() as AddressInfo;
    const address = `http://127.0.0.1:${String(port)}`;
    expect(await runHealthcheck(`${address}/healthy`)).toBe(0);
    expect(await runHealthcheck(`${address}/unhealthy`)).toBe(1);
    await new Promise((resolve) => admin.close(resolve));
    expect(await runHealthcheck(`${address}/healthy`)).toBe(1);
  });
});

describe('the status page image smoke test', () => {
  it('starts, links, publishes, kills, starts, and finds the change still there', () => {
    const smokeScript = readRepositoryFile('docker/status/smoke-test.sh');
    expect(smokeScript).toMatch(/^set -euo pipefail$/mu);
    const order = [
      'require_image_reference "$image"',
      '"$image" init --store ./page',
      'up --detach --wait status proxy',
      'stainlex status sign-in-link --email',
      "'timeZone=UTC'",
      'wait_for_component "$page/"',
      'in_compose kill status',
      'wait_for_component "$admin/components"',
      'in_compose stop status',
      'require_ordinary_user "$uid"',
      'require_size_under "$image"',
    ].map((step) => smokeScript.indexOf(step));
    expect(
      order.every((index) => index >= 0),
      order.join(','),
    ).toBe(true);
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    expect(smokeScript).toContain(`admin='${localTryUrls.admin}'`);
    expect(smokeScript).toContain(`page='${localTryUrls.page}'`);
  });
});
