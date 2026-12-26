import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { startFakeNpmRegistry } from '../support/fake-npm-registry.mts';
import { startFakePypiIndex } from '../support/fake-pypi-index.mts';
import { addGoModuleFromTag, startFakeGoProxy } from '../support/go-proxy-from-tag.mts';
import type { IPackageJson } from './interfaces/i-package-json.js';
import type { IC7PublishRequest, IC7Publication, IC7Target } from './interfaces/i-c7-target.js';
import { runTool } from '../support/registry-tool-runner.mts';
import { git } from './m6-f38-release-support.js';
import { runPublishScriptAgainstFake } from './m6-f39-publishing-support.js';
import { sdkRepositoryName } from './m6-success-criterion-7-support.js';

/** The `production_repo` every target names: its SDK repository's name and its release branch. */
const productionRepo = `production_repo: ${sdkRepositoryName}#main`;

/** Reads the released tree's `package.json`. */
function readPackageJson(releasedTree: string): IPackageJson {
  return JSON.parse(readFileSync(join(releasedTree, 'package.json'), 'utf8')) as IPackageJson;
}

/**
 * Runs the released tree's own `bin/publish-npm` against the fake npm registry with the real npm CLI.
 * Only `pnpm` (the build, with no dependencies to install offline) and `jq` are stubbed, as task 579's
 * scratch SDK stubs them; the registry is the fake and the files are the released tree's.
 */
async function publishToNpmFake(request: IC7PublishRequest): Promise<IC7Publication> {
  const registry = await startFakeNpmRegistry();
  try {
    const { name, version } = readPackageJson(request.releasedTree);
    const released = { name, version };
    const script = readFileSync(join(request.releasedTree, 'bin/publish-npm'), 'utf8');
    const run = await runPublishScriptAgainstFake(script, version, registry, {
      sdkTree: request.releasedTree,
    });
    if (run.exitCode !== 0) {
      throw new Error(`bin/publish-npm exited ${String(run.exitCode)}:\n${run.output}`);
    }
    const packument = registry.readPackument(released.name);
    return {
      released,
      published: { name: packument?.name ?? '', version: packument?.['dist-tags'].latest ?? '' },
    };
  } finally {
    await registry.stop();
  }
}

/**
 * Builds the released Python tree with `uv` and uploads it to the fake PyPI index. The Python writer
 * is shipped (task 520-P), so the case runs. The release PR bumps `pyproject.toml`'s `[project]
 * version` through the `toml` extra file (task 597-P), so the version check reads the released tree's
 * bumped version.
 */
async function publishToPypiFake(request: IC7PublishRequest): Promise<IC7Publication> {
  const index = await startFakePypiIndex();
  try {
    const cwd = request.releasedTree;
    await runTool('uv', ['build'], { cwd });
    await runTool('uv', ['publish', '--publish-url', index.publishUrl, '--token', 'fake'], { cwd });
    const [file] = index.files;
    const pyproject = readFileSync(join(cwd, 'pyproject.toml'), 'utf8');
    const released = {
      name: /^name\s*=\s*"(?<value>[^"]+)"/mu.exec(pyproject)?.groups?.value ?? '',
      version: /^version\s*=\s*"(?<value>[^"]+)"/mu.exec(pyproject)?.groups?.value ?? '',
    };
    return { released, published: { name: file?.name ?? '', version: file?.version ?? '' } };
  } finally {
    await index.stop();
  }
}

/**
 * Puts the release tag's module into a fake Go proxy and reads back what the proxy lists. The Go
 * writer is shipped (task 520-G), so the case runs. The released version is the tree's
 * `internal/version.go` `PackageVersion`, which the release PR bumps through its
 * `x-release-please-version` marker; the published one is the proxy's newest version, the tag less
 * its `v` (Go publishes by tag, F39).
 */
async function publishToGoProxyFake(request: IC7PublishRequest): Promise<IC7Publication> {
  const proxyRoot = join(request.root, 'go-proxy');
  const repositoryDirectory = join(request.root, 'go-released');
  cpSync(request.releasedTree, repositoryDirectory, { recursive: true });
  git(repositoryDirectory, ['init', '--quiet', '--initial-branch=main']);
  git(repositoryDirectory, ['add', '--all']);
  git(repositoryDirectory, ['commit', '--quiet', '-m', `release: ${request.version}`]);
  git(repositoryDirectory, ['tag', request.tag]);
  const goMod = readFileSync(join(repositoryDirectory, 'go.mod'), 'utf8');
  const modulePath = /^module\s+(?<value>\S+)/mu.exec(goMod)?.groups?.value ?? '';
  await addGoModuleFromTag(proxyRoot, { repositoryDirectory, modulePath, tag: request.tag });
  const proxy = await startFakeGoProxy(proxyRoot);
  try {
    const response = await fetch(`${proxy.proxyUrl}/${modulePath}/@v/list`);
    const listed = (await response.text()).split('\n').filter((line) => line !== '');
    const versionFile = readFileSync(join(repositoryDirectory, 'internal/version.go'), 'utf8');
    return {
      released: {
        name: modulePath,
        version: /PackageVersion\s*=\s*"(?<value>[^"]+)"/u.exec(versionFile)?.groups?.value ?? '',
      },
      published: { name: modulePath, version: listed.at(-1)?.replace(/^v/u, '') ?? '' },
    };
  } finally {
    await proxy.stop();
  }
}

/** The package.json file the release PR bumps for the TypeScript target. */
const packageJsonExtraFile = { type: 'json', path: 'package.json', jsonpath: '$.version' } as const;

/** The pyproject.toml file the release PR bumps for the Python target (task 597-P). */
const pyprojectExtraFile = {
  type: 'toml',
  path: 'pyproject.toml',
  jsonpath: '$.project.version',
} as const;

/** The targets of the success criterion 7 flow; Python runs since 520-P and Go since 520-G. */
export const criterionTargets: readonly IC7Target[] = [
  {
    target: 'typescript',
    targetConfig: `{ package_name: acme, ${productionRepo}, publish: { npm: true } }`,
    releaseType: 'node',
    extraFiles: [packageJsonExtraFile],
    publish: publishToNpmFake,
  },
  {
    target: 'python',
    targetConfig: `{ package_name: acme, ${productionRepo}, publish: { pypi: true } }`,
    releaseType: 'python',
    extraFiles: [pyprojectExtraFile],
    publish: publishToPypiFake,
  },
  {
    target: 'go',
    targetConfig: `{ package_name: acme, ${productionRepo} }`,
    releaseType: 'go',
    // As hypeman-go's pinned release-please-config.json lists it (`H release-please-config.json`@8dd4897).
    extraFiles: ['internal/version.go'],
    publish: publishToGoProxyFake,
  },
];
