import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

import {
  type ISdkModel,
  ModelNamingService,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import { GoNamingService } from '@stainlex/target-go/naming';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../../go/test/go-process.js';
import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { listStubFiles } from '../test-support/cli-stub-module.spec-support.js';
import { buildCliWriteContext } from '../test-support/cli-write-context.spec-support.js';
import { CliClientOptionsService } from './cli-client-options.service.js';
import { CliEntryPointService } from './cli-entry-point.service.js';
import { CliRootCommandService } from './cli-root-command.service.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const binaryFile = process.platform === 'win32' ? 'acme-cli.exe' : 'acme-cli';
const toolchain = new ToolchainService(new EnvService());
/** The files under test, of everything in the built module. */
const generatedPaths = [
  'cmd/acme-cli/main.go',
  'pkg/cmd/clientoptions.go',
  'pkg/cmd/cmd.go',
  'pkg/cmd/version.go',
];
/** The command every case runs. */
const command = ['accounts', 'retrieve'];

/** What one run of the CLI printed, and its exit code. */
interface ICliRun {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * The fixture's model on one Go surface, its credential a key in the query.
 *
 * @param isV2 - whether the SDK is on the v2 surface.
 * @param packageName - the SDK's package name.
 */
async function buildModel(isV2: boolean, packageName: string): Promise<ISdkModel> {
  const model = await buildFixtureModel(join(repositoryRoot, 'test/fixtures/cli'), ['go', 'cli']);
  if (model.goTarget === null) {
    throw new Error('the CLI fixture has no targets.go');
  }
  return {
    ...model,
    goTarget: { ...model.goTarget, enableV2: isV2, packageName },
    client: {
      ...model.client,
      securitySchemes: model.client.securitySchemes.map((scheme) => ({
        ...scheme,
        kind: SecuritySchemeKind.apiKey,
        apiKeyName: 'api_key',
        apiKeyLocation: ParameterLocation.query,
      })),
    },
  };
}

/**
 * The generated `cmd.go`, `main.go` and `version.go`, built and run offline against stubs of the fixed
 * runtime and the SDK, on both Go surfaces. Goldens cannot show that they compile, or that the `go`
 * directive the CLI declares is enough for its modules. Task 816 builds the whole CLI. The SDK's
 * package on v2 is `app`, a name `main.go` uses itself.
 */
describe.each([
  { surface: 'v1', isV2: false, packageName: 'acme' },
  { surface: 'v2', isV2: true, packageName: 'app' },
])('the generated entry point over a $surface SDK named $packageName', ({ isV2, packageName }) => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-cli-entry-point-'));
  let goDirective = '';

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    const context = buildCliWriteContext(await buildModel(isV2, packageName));
    const entryPointService = new CliEntryPointService();
    const clientOptions = new CliClientOptionsService(
      new GoNamingService(new ModelNamingService()),
    ).buildFile(context);
    for (const { path, content } of [
      new CliRootCommandService().buildFile(context),
      entryPointService.buildMainFile(context),
      entryPointService.buildVersionFile(context),
      clientOptions,
      ...listStubFiles(context, clientOptions.content),
    ]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    goDirective = `\ngo ${context.identity.goVersion}\n`;
    // `-mod=mod` adds the indirect requirements, and raises a `go` directive too low for the modules.
    await runGoOffline(root, ['build', '-mod=mod', '-o', binaryFile, './cmd/acme-cli']);
  }, goColdBuildTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Runs the built CLI in the module's root. */
  const runCli = (args: readonly string[], env: Record<string, string> = {}): Promise<ICliRun> =>
    new Promise((settle) => {
      execFile(
        join(root, binaryFile),
        args,
        { cwd: root, env: new EnvService().resolveChildEnvironment(env), encoding: 'utf8' },
        (error, stdout, stderr) => {
          settle({ code: typeof error?.code === 'number' ? error.code : 0, stdout, stderr });
        },
      );
    });

  it(
    'is formatted, vets, and builds with the go directive it declares',
    async () => {
      const unformatted = listUnformattedGoFiles(toolchain, root);
      expect(generatedPaths.filter((path) => !existsSync(join(root, path)))).toEqual([]);
      expect(unformatted.filter((path) => generatedPaths.includes(path))).toEqual([]);
      expect(readFileSync(join(root, 'go.mod'), 'utf8')).toContain(goDirective);
      await runGoOffline(root, ['vet', '-mod=readonly', './...']);
    },
    goColdBuildTimeoutMs,
  );

  it('prints an API error to stderr, its credentials redacted, and exits 1', async () => {
    const { code, stdout, stderr } = await runCli(command, {
      STUB_URL:
        'https://jane:hunter2@api.example/x?limit=1&api_key=sk_live&api%5Fkey=sk_two&q=a%20b',
    });

    expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
    expect(stderr).toBe(
      'GET "https://REDACTED@api.example/x?limit=1&api_key=REDACTED&api%5Fkey=REDACTED&q=a%20b": 404 Not Found\n' +
        'auto false {"message":"missing"}\n',
    );
  });

  it.each([
    'oops',
    '<html>502 Bad Gateway</html>',
    '502 Bad Gateway',
    '{"message":"cut',
    '{"message":"one"}{"message":"two"}',
    '',
  ])('hands the runtime the body %j as it was sent (CB-1)', async (body) => {
    const { code, stderr } = await runCli(command, {
      STUB_BODY: body,
      STUB_URL: 'https://api.example/x',
    });

    expect(code).toBe(1);
    expect(stderr).toBe(`GET "https://api.example/x": 404 Not Found\nsent ${body}\n`);
  });

  it('redacts the address of a request that got no answer', async () => {
    const { code, stderr } = await runCli(command, {
      STUB_FAILURE: 'dial',
      STUB_URL: 'https://jane@api.example/x?api_key=sk_live',
    });

    expect(code).toBe(1);
    expect(stderr).toBe(
      'call failed: Get "https://REDACTED@api.example/x?api_key=REDACTED": unexpected EOF\n',
    );
  });

  it('keeps the exit code an error carries', async () => {
    expect(await runCli(command, { STUB_FAILURE: 'exit' })).toEqual({
      code: 7,
      stdout: '',
      stderr: 'custom\n',
    });
  });

  it('refuses a bad base URL, format and environment before any request', async () => {
    expect(await runCli(command, { ACME_BASE_URL: 'api.example' })).toMatchObject({
      code: 1,
      stderr: 'ACME_BASE_URL is missing a scheme\n',
    });
    for (const [flag, message] of [
      ['--base-url', '--base-url is missing a scheme'],
      ['--format', 'format "nope" is not one of: auto, json'],
      ['--environment', 'environment "nope" is not one of: production, sandbox'],
    ] as const) {
      const { code, stderr } = await runCli([flag, 'nope', ...command]);
      expect(code).toBe(1);
      expect(stderr).toContain(message);
    }
  });

  it('takes a format in any case', async () => {
    const { stderr } = await runCli(['--format', 'Auto', '--format-error', 'JSON', ...command], {
      STUB_URL: 'https://api.example/x',
    });

    expect(stderr).toContain('json true {"message":"missing"}\n');
  });

  it('hands completion its words unparsed, whatever the base URL', async () => {
    expect(
      await runCli(['__complete', 'accounts', '--for'], { ACME_BASE_URL: 'api.example' }),
    ).toEqual({ code: 0, stdout: '[accounts --for]\n', stderr: '' });
  });

  it('writes man/man1/acme-cli.1.gz by default, the same bytes twice', async () => {
    const page = join(root, 'man/man1/acme-cli.1');

    expect((await runCli(['@manpages'])).code).toBe(0);
    expect(existsSync(page)).toBe(false);
    const first = readFileSync(`${page}.gz`);
    expect(gunzipSync(first).toString('utf8')).toContain('acme-cli');
    // The gzip header's time is bytes 4 to 7: none.
    expect([...first.subarray(4, 8)]).toEqual([0, 0, 0, 0]);
    expect((await runCli(['@manpages', '-o', 'man'])).code).toBe(0);
    expect(readFileSync(`${page}.gz`)).toEqual(first);
  });

  it('writes the man page as text under --text, and both under both flags', async () => {
    expect((await runCli(['@manpages', '-o', 'text', '--text'])).code).toBe(0);
    expect(existsSync(join(root, 'text/man1/acme-cli.1'))).toBe(true);
    expect(existsSync(join(root, 'text/man1/acme-cli.1.gz'))).toBe(false);
    expect((await runCli(['@manpages', '-o', 'both', '--text', '--gzip'])).code).toBe(0);
    expect(existsSync(join(root, 'both/man1/acme-cli.1'))).toBe(true);
    expect(existsSync(join(root, 'both/man1/acme-cli.1.gz'))).toBe(true);
  });
});
