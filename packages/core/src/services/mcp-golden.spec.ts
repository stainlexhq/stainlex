import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { mcpFixtures } from '../../../../test/support/determinism-fixtures.mjs';
import type { ITreeManifest } from '../../../../test/support/interfaces/i-determinism-manifest.js';
import { buildTreeManifest, listFiles } from '../../../../test/support/tree-manifest.mjs';
import { createStainlexCore } from '../core.module.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { buildAcmeTargetInputs, createAcmeBuildRequest } from './acme-model.spec-support.js';
import {
  describeFileChange,
  withoutMcpServer,
  writeTypeScriptSdk,
} from './mcp-golden.spec-support.js';

/** The repository root, from `src/services/`. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The MCP server's package in the SDK, and the templates that most of its files are copied from. */
const packagePath = 'packages/mcp-server/';
const templatePath = join(repositoryRoot, 'packages/targets/typescript/runtime/mcp-server');

/** The golden of the copied files, by hash, and the golden of what the server changes in the rest of the SDK. */
const templateGoldenName = 'template-files.txt';
const sdkChangesGoldenName = 'sdk-changes.txt';

/** Resolves an MCP fixture's directory. */
const resolveFixture = (name: string): string => join(repositoryRoot, 'test/fixtures/mcp', name);

/** Reads a file of a written SDK; a file that is not there is empty. */
const readIfWritten = (path: string): string =>
  existsSync(path) ? readFileSync(path, 'utf8') : '';

/**
 * The generated MCP server of each MCP fixture (F31, M9 task 764) against `test/fixtures/mcp/<fixture>/golden/`: the files
 * that are made from the API as text, those that are copied from a template by hash, and what the server changes in the
 * rest of the SDK. Not covered: the files' modes, and the
 * hash of the configuration in `.stats.yml`, which a real build computes from the file.
 *
 * To rewrite the goldens after a change that is meant, run this file with `-u` and read the diff. A golden of a file
 * that is written no more is deleted by hand, and new ones pass on the second run.
 */
describe.each([...mcpFixtures.keys()])('the generated MCP server of %s', (name) => {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-mcp-golden-'));
  const sdkPath = join(scratchRoot, 'first');
  const goldenPath = join(resolveFixture(name), 'golden');
  let inputs: ITargetBuildInputs;
  let sdk: ITreeManifest;

  beforeAll(async () => {
    inputs = await buildAcmeTargetInputs(resolveFixture(name));
    await writeTypeScriptSdk(inputs, sdkPath);
    sdk = buildTreeManifest(sdkPath);
  });

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it(`matches the ${name} MCP golden`, async () => {
    const paths = Object.keys(sdk.files).filter((path) => path.startsWith(packagePath));
    const isTemplate = (path: string): boolean =>
      existsSync(join(templatePath, path.slice(packagePath.length)));
    const goldens = new Map(
      paths
        .filter((path) => !isTemplate(path))
        .map((path) => [path, readFileSync(join(sdkPath, path), 'utf8')]),
    );
    goldens.set(
      templateGoldenName,
      paths
        .filter(isTemplate)
        .map((path) => `${sdk.files[path] ?? ''}  ${path}\n`)
        .join(''),
    );
    goldens.set(sdkChangesGoldenName, await describeSdkChanges());

    for (const [path, text] of goldens) {
      expect(text, path).not.toContain('\r');
      await expect(text, path).toMatchFileSnapshot(join(goldenPath, path));
    }
    expect(listFiles(goldenPath)).toEqual([...goldens.keys()].sort());
  });

  /** Writes the SDK without the server, and describes every file outside the package that is not the same. */
  async function describeSdkChanges(): Promise<string> {
    const plainPath = join(scratchRoot, 'without-mcp');
    await writeTypeScriptSdk(withoutMcpServer(inputs), plainPath);
    const { files: plainFiles } = buildTreeManifest(plainPath);
    return [...new Set([...Object.keys(plainFiles), ...Object.keys(sdk.files)])]
      .filter((path) => !path.startsWith(packagePath) && plainFiles[path] !== sdk.files[path])
      .sort()
      .map((path) =>
        describeFileChange(
          path,
          readIfWritten(join(plainPath, path)),
          readIfWritten(join(sdkPath, path)),
        ),
      )
      .join('');
  }

  it('is byte-identical in a second build', async () => {
    const secondPath = join(scratchRoot, 'second');
    await writeTypeScriptSdk(await buildAcmeTargetInputs(resolveFixture(name)), secondPath);

    expect(buildTreeManifest(secondPath)).toEqual(sdk);
  });

  it('names no hosted Stainless service', () => {
    const guard = spawnSync(
      process.execPath,
      [
        join(repositoryRoot, 'tools/check-no-hosted-stainless.mjs'),
        '--root',
        sdkPath,
        '--sdk-output',
      ],
      { encoding: 'utf8' },
    );

    expect(guard.status, guard.stdout).toBe(0);
  });
});

describe('the description of a changed file', () => {
  it('shows a line that only moved, and where', () => {
    expect(describeFileChange('build', 'a\nsdk\nserver\n', 'a\nserver\nsdk\n')).toBe(
      '=== build\n@ after: a\n- sdk\n@ after: server\n+ sdk\n',
    );
  });
});

describe("Honcho's MCP fixture (F31, D198)", () => {
  it("is Plastic Labs' configuration as they publish it", () => {
    expect(readFileSync(join(resolveFixture('honcho'), 'stainlex.yml'), 'utf8')).toBe(
      readFileSync(join(repositoryRoot, 'test/fixtures/openapi/honcho/stainless.yml'), 'utf8'),
    );
  });

  it('gives one Config/Deprecated Note, for enable_all_resources', async () => {
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });

    const { diagnostics, error } = await core.lint(
      createAcmeBuildRequest(resolveFixture('honcho')),
    );

    expect(error).toBeNull();
    expect(diagnostics.filter(({ code }) => code === 'Config/Deprecated')).toMatchObject([
      {
        severity: 'note',
        location: {
          config: { keyPath: 'targets.node.options.mcp_server.enable_all_resources' },
        },
      },
    ]);
  });
});
