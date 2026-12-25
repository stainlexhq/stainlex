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

describe('the MCP package after scripts/build-all (F31, D197, M9 task 753)', () => {
  it('has dist in the packed tarball', () => {
    const build = run('bash', ['scripts/build-all'], sdkPath);
    expect(build.output, 'build-all').not.toContain('rror');
    expect(build.status).toBe(0);

    const pack = run('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], serverPath);
    expect(pack.status, pack.output).toBe(0);
    const [{ files }] = JSON.parse(pack.output.slice(pack.output.indexOf('['))) as [
      { files: Array<{ path: string }> },
    ];
    const paths = files.map(({ path }) => path);

    expect(paths).toContain('dist/index.js');
    expect(paths).toContain('src/docs-index.json');
  });

  it('packs the SDK version in place of the link, and restores package.json', () => {
    const before = readFileSync(join(serverPath, 'package.json'), 'utf8');
    const pack = run(
      'npm',
      ['pack', '--json', '--silent', '--pack-destination', scratch],
      serverPath,
    );
    expect(pack.status, pack.output).toBe(0);
    const tarball = (
      JSON.parse(pack.output.slice(pack.output.indexOf('['))) as [{ filename: string }]
    )[0].filename;
    const unpacked = run('tar', ['-xzOf', tarball, 'package/package.json'], scratch);
    const sdkVersion = (
      JSON.parse(readFileSync(join(sdkPath, 'package.json'), 'utf8')) as { version: string }
    ).version;

    const { dependencies } = JSON.parse(unpacked.output) as {
      dependencies: Record<string, string>;
    };

    expect(dependencies.acme).toBe(sdkVersion);
    expect(Object.values(dependencies).filter((range) => /^(link|file):/u.test(range))).toEqual([]);
    expect(readFileSync(join(serverPath, 'package.json'), 'utf8')).toBe(before);
  });
});
