import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import type { ISdkJson, ITargetWriterContext } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  buildAcmeFixtureModel,
  typeScriptWriter,
  writeFiles,
} from '../test-support/sdk-pipeline.spec-support.js';

/**
 * A stand-in for `tsc`, which this spec cannot install offline: it copies every `.ts` file under the
 * project's `rootDir` to `outDir` as `.js` and `.d.ts`, which is all the package's build and `npm pack`
 * look at. The real compiler runs in the seeded e2e (`mcp-skeleton.e2e.spec.ts`).
 */
const fakeCompiler = `
const { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } = require('node:fs');
const { join, relative } = require('node:path');
const args = process.argv.slice(2);
const project = args[args.indexOf('-p') + 1];
const { compilerOptions } = JSON.parse(readFileSync(project, 'utf8'));
const outDir = args.includes('--outDir') ? args[args.indexOf('--outDir') + 1] : compilerOptions.outDir;
const walk = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]);
for (const file of walk(compilerOptions.rootDir).filter((path) => path.endsWith('.ts'))) {
  const target = join(outDir, relative(compilerOptions.rootDir, file)).slice(0, -3);
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target + '.js', readFileSync(file, 'utf8'));
  writeFileSync(target + '.d.ts', '');
}
`;

const emptySdkJson: ISdkJson = {
  name: 'acme',
  kind: 'spec',
  security_schemes: [],
  resources: {},
  diagnostics: {},
  metadata: {},
  readme: {},
  decls: {},
  snippets: {},
  snippetResponses: {},
  docs: { languages: [] },
};

const context: ITargetWriterContext = {
  generatorVersion: '0.0.0-test',
  sdkJson: emptySdkJson,
  dependencyReleases: new Map(),
};

const scratch = mkdtempSync(join(tmpdir(), 'stainlex-mcp-package-'));
const sdkPath = join(scratch, 'sdk');
const serverPath = join(sdkPath, 'packages/mcp-server');

/** What a command printed, and how it exited. */
interface ICommandOutcome {
  /** Its standard output and error, together. */
  output: string;
  /** Its exit status. */
  status: number | null;
}

/**
 * Runs a command.
 *
 * @param command - the program.
 * @param args - its arguments.
 * @param cwd - where it runs.
 */
function run(command: string, args: readonly string[], cwd: string): ICommandOutcome {
  const result = spawnSync(command, [...args], {
    cwd,
    encoding: 'utf8',
    shell: process.platform === 'win32' && command === 'npm',
  });
  return { output: `${result.stdout}${result.stderr}`, status: result.status };
}

beforeAll(async () => {
  const plainModel = await buildAcmeFixtureModel();
  const model: ISdkModel = {
    ...plainModel,
    typescriptTarget: {
      target: 'typescript',
      packageName: 'acme',
      mcpServer: {
        packageName: 'acme-mcp',
        isCodeToolEnabled: true,
        isDocsToolEnabled: true,
        isCloudflareWorkerGenerated: false,
        instructions: null,
        oauthResourceMetadata: null,
        oauthAuthorizationFlow: null,
        codePermissions: {
          isHttpGetAllowed: null,
          allowedMethodPatterns: null,
          blockedMethodPatterns: [],
        },
        docker: null,
      },
    },
  };
  writeFiles(sdkPath, await typeScriptWriter.write(model, context));
  writeFileSync(join(sdkPath, 'LICENSE'), 'The licence\n');
  // The SDK's own build is not what is under test: a stub leaves its `dist`, as a real one does.
  writeFileSync(join(sdkPath, 'scripts/build'), 'mkdir -p dist && echo "" > dist/index.js\n');
  // Packing the bundle installs from the network and runs `mcpb`, so the build's last step is a stub here.
  writeFileSync(join(serverPath, 'scripts/pack-bundle'), 'echo packing-stubbed\n');
  const binDirectory = join(sdkPath, 'node_modules/.bin');
  mkdirSync(binDirectory, { recursive: true });
  writeFileSync(join(binDirectory, 'tsc.cjs'), fakeCompiler);
  writeFileSync(
    join(binDirectory, 'tsc'),
    '#!/usr/bin/env bash\nexec node "$(dirname "$0")/tsc.cjs" "$@"\n',
  );
  chmodSync(join(binDirectory, 'tsc'), 0o755);
  mkdirSync(join(serverPath, 'node_modules/.bin'), { recursive: true });
  writeFileSync(join(serverPath, 'node_modules/.bin/tsc.cjs'), fakeCompiler);
  writeFileSync(
    join(serverPath, 'node_modules/.bin/tsc'),
    '#!/usr/bin/env bash\nexec node "$(dirname "$0")/tsc.cjs" "$@"\n',
  );
  chmodSync(join(serverPath, 'node_modules/.bin/tsc'), 0o755);
}, 120_000);

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** What the tests read of a `package.json`. */
interface IPackedManifest {
  /** The version. */
  version: string;
  /** What it depends on, name to range. */
  dependencies: Record<string, string>;
}

const publishPath = join(serverPath, 'publish');

/** Reads a `package.json`. */
function readManifest(directory: string): IPackedManifest {
  return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as IPackedManifest;
}

/** Packs the folder the package is published from, and reads one file of the tarball. */
function packAndRead(file: string): string {
  const pack = run('npm', ['pack', '--silent', '--pack-destination', scratch], publishPath);
  expect(pack.status, pack.output).toBe(0);
  return run('tar', ['-xzOf', pack.output.trim(), `package/${file}`], scratch).output;
}

describe('the MCP package after scripts/build-all (F31, D197, M9 task 753)', () => {
  let sourceManifest = '';

  beforeAll(() => {
    sourceManifest = readFileSync(join(serverPath, 'package.json'), 'utf8');
    const build = run('bash', ['scripts/build-all'], sdkPath);
    expect(build.output, 'build-all').not.toContain('rror');
    expect(build.status).toBe(0);
  }, 60_000);

  it('has everything the server reads in the packed tarball, and the licence', () => {
    const pack = run('npm', ['pack', '--dry-run', '--json'], publishPath);
    expect(pack.status, pack.output).toBe(0);
    const [{ files }] = JSON.parse(pack.output.slice(pack.output.indexOf('['))) as [
      { files: Array<{ path: string }> },
    ];
    const paths = files.map(({ path }) => path);

    expect(paths).toEqual(
      expect.arrayContaining([
        'LICENSE',
        'README.md',
        'dist/index.js',
        'src/docs-index.json',
        'src/endpoint-tools.json',
      ]),
    );
    expect(paths.filter((path) => /^(?:scripts|build$|tsconfig)/u.test(path))).toEqual([]);
  });

  // npm publishes the tarball and, as the registry's record, the `package.json` of the folder: they must say the same.
  it('names the plain version of the SDK, in the folder and in the tarball', () => {
    const staged = readManifest(publishPath);

    expect(staged.dependencies.acme).toBe(readManifest(sdkPath).version);
    expect(JSON.stringify(staged)).not.toMatch(/(?:link|file|workspace):/u);
    expect(staged).not.toHaveProperty('private');
    expect(staged).not.toHaveProperty('scripts');
    expect(staged).not.toHaveProperty('devDependencies');
    expect(JSON.parse(packAndRead('package.json'))).toEqual(staged);
  });

  // `bin/publish-npm` asks npm who may see the SDK, so the package names no level of its own (R85).
  it('names no access level unless the SDK is restricted, and goes to the registry the SDK names', () => {
    const sdkManifestPath = join(sdkPath, 'package.json');
    const sdkManifest = readFileSync(sdkManifestPath, 'utf8');
    const stage = (publishConfig: Readonly<Record<string, string>>): object => {
      const edited = { ...(JSON.parse(sdkManifest) as object), publishConfig };
      writeFileSync(sdkManifestPath, JSON.stringify(edited));
      const outcome = run('node', ['scripts/stage-package.cjs'], serverPath);
      expect(outcome.status, outcome.output).toBe(0);
      return readManifest(publishPath);
    };

    expect(readManifest(publishPath)).not.toHaveProperty('publishConfig');
    const registry = 'https://npm.acme.example/';
    expect(stage({ access: 'restricted', registry })).toMatchObject({
      publishConfig: { access: 'restricted', registry },
    });
    expect(stage({ access: 'public', registry })).toHaveProperty('publishConfig', { registry });
    writeFileSync(sdkManifestPath, sdkManifest);
    expect(run('node', ['scripts/stage-package.cjs'], serverPath).status).toBe(0);
  });

  // npm refuses a package whose `repository.url` is not the repository that publishes it with trusted publishing (C-2).
  it('names the repository of the SDK when the config names none, with its own folder', () => {
    const sdkManifestPath = join(sdkPath, 'package.json');
    const sdkManifest = readFileSync(sdkManifestPath, 'utf8');
    const stage = (repository: object | string): object => {
      const edited = { ...(JSON.parse(sdkManifest) as object), repository };
      writeFileSync(sdkManifestPath, JSON.stringify(edited));
      const outcome = run('node', ['scripts/stage-package.cjs'], serverPath);
      expect(outcome.status, outcome.output).toBe(0);
      return readManifest(publishPath);
    };
    const url = 'git+https://github.com/acme/acme-typescript.git';
    const directory = 'packages/mcp-server';

    expect(readManifest(publishPath)).not.toHaveProperty('repository');
    expect(stage({ type: 'git', url })).toMatchObject({
      repository: { type: 'git', url, directory },
    });
    expect(stage('github:acme/acme-typescript')).toMatchObject({
      repository: { type: 'git', url: 'github:acme/acme-typescript', directory },
    });
    writeFileSync(sdkManifestPath, sdkManifest);
    expect(run('node', ['scripts/stage-package.cjs'], serverPath).status).toBe(0);
  });

  // An SDK whose release PR knows nothing of the server moves the SDK's version alone (I-3).
  it("has the SDK's version, whatever its own package.json and manifest say", () => {
    const sdkManifestPath = join(sdkPath, 'package.json');
    const sdkManifest = readFileSync(sdkManifestPath, 'utf8');
    writeFileSync(sdkManifestPath, sdkManifest.replace(readManifest(sdkPath).version, '3.2.1'));
    const stage = run('node', ['scripts/stage-package.cjs'], serverPath);

    expect(stage.status, stage.output).toBe(0);
    expect(readManifest(publishPath).version).toBe('3.2.1');
    expect(readManifest(publishPath).dependencies.acme).toBe('3.2.1');
    const bundle = JSON.parse(readFileSync(join(publishPath, 'manifest.json'), 'utf8')) as object;
    expect(bundle).toMatchObject({ manifest_version: '0.3', version: '3.2.1' });
    expect(run('npm', ['pack', '--dry-run', '--json'], publishPath).output).not.toContain(
      '"manifest.json"',
    );

    writeFileSync(sdkManifestPath, sdkManifest);
    expect(run('node', ['scripts/stage-package.cjs'], serverPath).status).toBe(0);
  });

  it('never edits the source package.json, also when a pack fails', () => {
    const failed = run('npm', ['pack', '--pack-destination', './nope'], publishPath);

    expect(failed.status).not.toBe(0);
    expect(readFileSync(join(serverPath, 'package.json'), 'utf8')).toBe(sourceManifest);
    expect(JSON.parse(packAndRead('package.json'))).toEqual(readManifest(publishPath));
  });

  it('refuses to be published from the source folder, whose SDK is a link', () => {
    // Port 9 of this machine: were it not refused, it could reach no registry.
    const registry = ['--registry=http://127.0.0.1:9', '--//127.0.0.1:9/:_authToken=none'];
    const publish = run(
      'npm',
      ['publish', '--tag=latest', '--fetch-retries=0', ...registry],
      serverPath,
    );

    expect(publish.status).not.toBe(0);
    expect(publish.output).toContain('EPRIVATE');
  });

  // npm would take the newest versions for the bundle and the image, not those the SDK was tested with (M-7).
  it('gives npm the versions that are installed, for the bundle and the image', () => {
    const install = (path: string, manifest: object): void => {
      mkdirSync(join(sdkPath, path), { recursive: true });
      writeFileSync(join(sdkPath, path, 'package.json'), JSON.stringify(manifest));
    };
    const folder = join(scratch, 'locked');
    mkdirSync(folder);
    const server = JSON.parse(readFileSync(join(serverPath, 'package.json'), 'utf8')) as object;
    install('packages/mcp-server', {
      ...server,
      dependencies: { acme: 'link:../..', one: '^1.0.0', '@a/two': '2' },
    });
    install('packages/mcp-server/node_modules/one', {
      name: 'one',
      version: '1.0.5',
      dependencies: { '@a/two': '^1.1.0' },
      optionalDependencies: { absent: '1' },
    });
    install('packages/mcp-server/node_modules/one/node_modules/@a/two', {
      name: '@a/two',
      version: '1.1.9',
    });
    install('node_modules/@a/two', { name: '@a/two', version: '2.7.0' });
    const lock = run('node', ['scripts/lock-installed.cjs', folder], serverPath);

    expect(lock.status, lock.output).toBe(0);
    expect(readFileSync(join(folder, 'yarn.lock'), 'utf8')).toBe(
      `# yarn lockfile v1

"@a/two@2":
  version "2.7.0"
  resolved "https://registry.npmjs.org/@a/two/-/two-2.7.0.tgz"

"@a/two@^1.1.0":
  version "1.1.9"
  resolved "https://registry.npmjs.org/@a/two/-/two-1.1.9.tgz"

"one@^1.0.0":
  version "1.0.5"
  resolved "https://registry.npmjs.org/one/-/one-1.0.5.tgz"
`,
    );
    writeFileSync(join(serverPath, 'package.json'), sourceManifest);
  });

  it('stops with the reason when the server is not compiled', () => {
    rmSync(join(serverPath, 'dist'), { recursive: true });
    const stage = run('node', ['scripts/stage-package.cjs'], serverPath);

    expect(stage.status).not.toBe(0);
    expect(stage.output).toContain('dist/index.js');
  });
});
