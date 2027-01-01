import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { Ajv, type JSONSchemaType, type ValidateFunction } from 'ajv';

import { EnvService, ToolchainService } from '../../packages/core/src/index.js';
import { ToolchainKind } from '../../packages/writer-kit/src/index.js';
import { resolvePythonEnvironment } from '../../tools/lib/python-environment.mjs';
import { startFakeNpmRegistry } from '../support/fake-npm-registry.mts';
import { startFakePypiIndex } from '../support/fake-pypi-index.mts';
import { addGoModuleFromTag, startFakeGoProxy } from '../support/go-proxy-from-tag.mts';
import { runTool } from '../support/registry-tool-runner.mts';
import type { IFakePypiIndex } from '../support/interfaces/i-registry-fakes.js';
import { repositoryRoot } from './e2e-support.js';
import type { IPackageJson } from './interfaces/i-package-json.js';
import type {
  IM7GoDownload,
  IM7Publication,
  IM7ServedPackument,
} from './interfaces/i-m7-releases-flow.js';
import { specChangePath } from './m7-releases-flow-support.js';
import { runPublishScriptAgainstFake } from './m6-f39-publishing-support.js';

const toolchain = new ToolchainService(new EnvService());

/** Validates the JSON each leg reads back, so it is typed without a cast. */
const ajv = new Ajv({ allErrors: true });

/** The released tree's `package.json`: its name and version. */
const packageJsonSchema: JSONSchemaType<IPackageJson> = {
  type: 'object',
  properties: { name: { type: 'string' }, version: { type: 'string' } },
  required: ['name', 'version'],
};
const isPackageJson = ajv.compile(packageJsonSchema);

/** The packument the fake npm registry serves: its versions, keyed by version. */
const servedPackumentSchema: JSONSchemaType<IM7ServedPackument> = {
  type: 'object',
  properties: {
    versions: {
      type: 'object',
      required: [],
      additionalProperties: packageJsonSchema,
    },
  },
  required: ['versions'],
};
const isServedPackument = ajv.compile(servedPackumentSchema);

/** What `go mod download -json` prints: the module path and version it resolved. */
const goDownloadSchema: JSONSchemaType<IM7GoDownload> = {
  type: 'object',
  properties: { Path: { type: 'string' }, Version: { type: 'string' } },
  required: ['Path', 'Version'],
};
const isGoDownload = ajv.compile(goDownloadSchema);

/**
 * Parses JSON and checks it against a compiled schema.
 *
 * @param text - the JSON text.
 * @param validate - the schema's compiled validator, a type guard.
 * @returns the typed value.
 * @throws Error naming the schema errors when the value does not match.
 */
function parseJson<T>(text: string, validate: ValidateFunction<T>): T {
  const value: unknown = JSON.parse(text);
  if (!validate(value)) {
    throw new Error(`unexpected JSON: ${ajv.errorsText(validate.errors)}`);
  }
  return value;
}

/** The PyPI index `bin/publish-pypi` asks about files already uploaded (`pypiCheckUrl`). */
const pypiCheckUrl = 'https://pypi.org/simple/';

/** The Python minor of the seeded interpreter the PyPI leg builds with. */
const seededPythonMinor = '3.9';

/**
 * Lists the committed files of a released repository that name the spec change's new path: proof
 * the change, not only the version, reached what is published.
 *
 * @param repositoryDirectory - the released repository, at its release commit.
 * @returns the paths, none when the change is not in the tree.
 */
function listSpecChangeFiles(repositoryDirectory: string): string[] {
  const child = spawnSync('git', ['grep', '-l', '--fixed-strings', specChangePath, 'HEAD', '--'], {
    cwd: repositoryDirectory,
    encoding: 'utf8',
  });
  return child.stdout.split('\n').filter((line) => line !== '');
}

/** Writes a file and returns its path with forward slashes, as bash reads it on every platform. */
function writeScript(path: string, lines: readonly string[]): string {
  writeFileSync(path, `${lines.join('\n')}\n`, { mode: 0o755 });
  return path.replaceAll('\\', '/');
}

/**
 * Runs the released tree's own `bin/publish-npm` against the fake npm registry with M6's harness
 * (`runPublishScriptAgainstFake`: the real npm CLI, `pnpm` and `jq` stubbed as task 579 stubs them),
 * then reads the packument back over HTTP.
 *
 * @param releasedTree - the clone at the release tag.
 * @returns what the fake served.
 */
export async function publishToNpmFake(releasedTree: string): Promise<IM7Publication> {
  const registry = await startFakeNpmRegistry();
  try {
    const packageJson = parseJson(
      readFileSync(join(releasedTree, 'package.json'), 'utf8'),
      isPackageJson,
    );
    const script = readFileSync(join(releasedTree, 'bin/publish-npm'), 'utf8');
    const run = await runPublishScriptAgainstFake(script, packageJson.version, registry, {
      sdkTree: releasedTree,
    });
    const response = await fetch(`${registry.origin}/${encodeURIComponent(packageJson.name)}`);
    const served =
      response.status === 200
        ? Object.keys(parseJson(await response.text(), isServedPackument).versions)
        : [];
    return {
      name: packageJson.name,
      releasedVersion: packageJson.version,
      exitCode: run.exitCode,
      output: run.output,
      served,
      requestCount: registry.requests.length,
      changedFiles: listSpecChangeFiles(releasedTree),
    };
  } finally {
    await registry.stop();
  }
}

/**
 * Runs the released tree's own `bin/publish-pypi` against the fake PyPI index, then reads the
 * project's PEP 503 page back over HTTP.
 *
 * @param releasedTree - the clone at the release tag.
 * @param root - a scratch directory for the shim.
 * @param sharedIndex - a started fake to publish to, which the caller stops; a fresh one when absent.
 * @returns what the fake served: the file names its project page links.
 * @remarks
 * The script's bytes run unchanged. A `uv` shim first on `PATH` forwards to the real uv, swapping
 * the script's hard-coded check index (`https://pypi.org/simple/`) for the fake's and adding the
 * fake's upload URL to `uv publish` (which uv refuses in offline mode, so the shim lifts
 * `UV_OFFLINE` for that one call), as M6's npm harness puts a shim in front of npm. uv runs offline
 * from the seeded wheelhouse (`UV_OFFLINE`, `UV_NO_INDEX`, `UV_FIND_LINKS`), with `PYPI_TOKEN` set
 * to a fake and no OIDC token. `UV_PYTHON` names the seeded 3.9 interpreter, because the tree's
 * `.python-version` pins a patch release (3.9.18) the seeded cache does not hold and no download is
 * allowed.
 */
export async function publishToPypiFake(
  releasedTree: string,
  root: string,
  sharedIndex?: IFakePypiIndex,
): Promise<IM7Publication> {
  const index = sharedIndex ?? (await startFakePypiIndex());
  try {
    const stubs = join(root, 'pypi-stubs');
    mkdirSync(stubs, { recursive: true });
    const uv = toolchain.resolve(ToolchainKind.uv).replaceAll('\\', '/');
    writeScript(join(stubs, 'uv'), [
      '#!/usr/bin/env bash',
      'args=()',
      `for arg in "$@"; do [[ "$arg" == '${pypiCheckUrl}' ]] && arg='${index.indexUrl}'; args+=("$arg"); done`,
      // uv refuses to publish offline; the upload goes to the fake, the build stayed offline.
      `[[ "$1" == publish ]] && { args+=(--publish-url '${index.publishUrl}'); unset UV_OFFLINE; }`,
      `exec '${uv}' "\${args[@]}"`,
    ]);
    const launcher = writeScript(join(root, 'publish-pypi-launch'), [
      'unset ACTIONS_ID_TOKEN_REQUEST_TOKEN',
      "export PYPI_TOKEN='fake'",
      `stubs='${stubs.replaceAll('\\', '/')}'`,
      'if command -v cygpath > /dev/null; then stubs="$(cygpath -u "$stubs")"; fi',
      'PATH="$stubs:$PATH" exec bash ./bin/publish-pypi',
    ]);
    const run = await runTool('bash', [launcher], {
      cwd: releasedTree,
      environment: {
        ...resolvePythonEnvironment(repositoryRoot),
        UV_OFFLINE: '1',
        UV_NO_INDEX: '1',
        UV_FIND_LINKS: join(repositoryRoot, '.cache/wheelhouse'),
        UV_PYTHON_DOWNLOADS: 'never',
        // The tree's `.python-version` pins 3.9.18; the seeded interpreter is the same minor.
        UV_PYTHON: seededPythonMinor,
      },
    });
    const pyproject = readFileSync(join(releasedTree, 'pyproject.toml'), 'utf8');
    const name = /^name\s*=\s*"(?<value>[^"]+)"/mu.exec(pyproject)?.groups?.value ?? '';
    const page = await fetch(`${index.indexUrl}${name}/`);
    return {
      name,
      releasedVersion: /^version\s*=\s*"(?<value>[^"]+)"/mu.exec(pyproject)?.groups?.value ?? '',
      exitCode: run.exitCode,
      output: run.output,
      served: [...(await page.text()).matchAll(/>(?<file>[^<]+)<\/a>/gu)].map(
        (match) => match.groups?.file ?? '',
      ),
      requestCount: index.requests.length,
      changedFiles: listSpecChangeFiles(releasedTree),
    };
  } finally {
    if (sharedIndex === undefined) {
      await index.stop();
    }
  }
}

/**
 * Puts a released Go repository's tag into a Go proxy directory with M6's harness
 * (`addGoModuleFromTag`), serves it on loopback (`startFakeGoProxy`) and resolves `<module>@<tag>`
 * through it with the real `go mod download`, in a fresh module cache. Go publishes by tag (F39), so
 * the tag the release mode pushed is what is published.
 *
 * @param releasedTree - the clone at the release tag.
 * @param tag - the release tag.
 * @param root - the scratch directory.
 * @returns what the proxy served: the version `go mod download` resolved.
 */
export async function publishToGoProxyFake(
  releasedTree: string,
  tag: string,
  root: string,
): Promise<IM7Publication> {
  const goMod = readFileSync(join(releasedTree, 'go.mod'), 'utf8');
  const modulePath = /^module\s+(?<value>\S+)/mu.exec(goMod)?.groups?.value ?? '';
  const proxyRoot = join(root, 'go-proxy');
  await addGoModuleFromTag(proxyRoot, { repositoryDirectory: releasedTree, modulePath, tag });
  const proxy = await startFakeGoProxy(proxyRoot);
  try {
    const download = await runTool(
      toolchain.resolve(ToolchainKind.go),
      ['mod', 'download', '-json', `${modulePath}@${tag}`],
      {
        cwd: root,
        environment: {
          GOPROXY: proxy.proxyUrl,
          GOSUMDB: 'off',
          GONOSUMDB: '*',
          GOFLAGS: '-mod=mod -modcacherw',
          GOWORK: 'off',
          GOMODCACHE: join(root, 'go-mod-cache'),
          GOTOOLCHAIN: 'local',
        },
      },
    );
    const resolved = parseJson(download.stdout, isGoDownload);
    return {
      name: modulePath,
      releasedVersion: tag,
      exitCode: download.exitCode,
      output: download.output,
      served: [`${resolved.Path}@${resolved.Version}`],
      requestCount: proxy.requests.length,
      changedFiles: listSpecChangeFiles(releasedTree),
    };
  } finally {
    await proxy.stop();
  }
}
