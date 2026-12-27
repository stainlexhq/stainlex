import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const checker = fileURLToPath(new URL('./check-no-hosted-stainless.mjs', import.meta.url));
const realConfigFixture = fileURLToPath(
  new URL(
    '../test/fixtures/config/real/stainless-docs-platform-stainless-v0/stainless.yml',
    import.meta.url,
  ),
);

describe('check-no-hosted-stainless --sdk-output (P8, D179)', () => {
  let sdkRoot = '';

  beforeEach(() => {
    sdkRoot = mkdtempSync(join(tmpdir(), 'stainlex-hosted-guard-'));
  });

  afterEach(() => {
    rmSync(sdkRoot, { recursive: true, force: true });
  });

  /**
   * Runs the guard over the temporary SDK output.
   *
   * @returns its exit code and its stdout.
   */
  function scanSdkOutput(): { status: number | null; stdout: string } {
    const { status, stdout } = spawnSync(
      process.execPath,
      [checker, '--root', sdkRoot, '--sdk-output'],
      { encoding: 'utf8' },
    );
    return { status, stdout };
  }

  it.each([
    'api.stainless.com',
    'vscode.stainless.com',
    'stldocs.app',
    '@stainless/sdk-json',
    '@stainless-api/docs',
  ])('bans %s in SDK output', (identifier) => {
    writeFileSync(join(sdkRoot, 'README.md'), `See https://${identifier}/x\n`);

    const { status, stdout } = scanSdkOutput();

    expect(status).toBe(1);
    expect(stdout).toContain(`README.md: contains '${identifier}'`);
  });

  it('bans stlmcp.com in SDK output', () => {
    mkdirSync(join(sdkRoot, 'packages', 'mcp-server'), { recursive: true });
    writeFileSync(
      join(sdkRoot, 'packages', 'mcp-server', 'package.json'),
      '"https://STLMCP.com"\n',
    );

    const { status, stdout } = scanSdkOutput();

    expect(status).toBe(1);
    expect(stdout).toContain("packages/mcp-server/package.json: contains 'stlmcp.com'");
  });

  it('bans the docs-ui package through the @stainless-api/docs substring', () => {
    writeFileSync(
      join(sdkRoot, 'package.json'),
      '{ "dependencies": { "@stainless-api/docs-ui": "1" } }\n',
    );

    expect(scanSdkOutput().status).toBe(1);
  });

  it('allows a user homepage on stainless.com', () => {
    writeFileSync(join(sdkRoot, 'package.json'), '{ "homepage": "https://stainless.com" }\n');

    expect(scanSdkOutput().status).toBe(0);
  });

  it('allows a user package scope @stainless-api/', () => {
    // The whole fixture is Stainless's own config, which names its own API host, so only its package-scope lines
    // are scanned.
    const scopeLines = readFileSync(realConfigFixture, 'utf8')
      .split('\n')
      .filter((line) => line.includes('@stainless-api/'));
    writeFileSync(join(sdkRoot, 'stainless.yml'), `${scopeLines.join('\n')}\n`);

    expect(scopeLines.length).toBeGreaterThan(0);
    expect(scanSdkOutput().status).toBe(0);
  });

  it('still bans the four identifiers it always banned', () => {
    writeFileSync(join(sdkRoot, 'a.txt'), 'npm.pkg.stainless.com stainless-sdks\n');

    expect(scanSdkOutput().status).toBe(1);
  });
});
