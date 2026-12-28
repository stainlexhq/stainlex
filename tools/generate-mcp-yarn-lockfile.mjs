#!/usr/bin/env node
// Writes `tools/seeds/mcp-server-yarn.lock`, which `tools/seed-mcp-package.mjs` installs from with `--frozen-lockfile`.
//
// Yarn 1 has no release-age rule. So it resolves here through a registry on this machine that passes on npm's answers
// without the versions younger than the repository's own limit (`minimumReleaseAge` in `pnpm-workspace.yaml`): no such
// version can enter the lockfile, for a dependency of a dependency either (R86).
//
// One lockfile covers the two folders a bootstrap installs, the SDK and its MCP server: Yarn takes a frozen lockfile
// that holds more than a folder asks for.
//
// THIS SCRIPT USES THE NETWORK. Run it when the SDK's or the server's dependencies change; the spec of the seed fails
// until the lockfile matches them.
//
// Usage: node tools/generate-mcp-yarn-lockfile.mjs      (after `pnpm build`; needs Yarn 1)

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { EnvService } from '@stainlex/core';
import { parse } from 'yaml';

import { buildMcpSdk, mcpYarnLockfile } from './seed-mcp-package.mjs';

const npmRegistry = 'https://registry.npmjs.org';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

/**
 * Leaves the versions published after the cutoff out of a package's metadata.
 *
 * @param {{ versions: Record<string, object>, time: Record<string, string>, 'dist-tags': Record<string, string> }} metadata
 *   - npm's full answer.
 * @param {Date} cutoff - the moment.
 * @returns {object} the metadata without them, and without a tag that names one.
 */
function leaveOutYoungVersions(metadata, cutoff) {
  const isOldEnough = (version) => new Date(metadata.time[version] ?? Number.NaN) <= cutoff;
  return {
    ...metadata,
    versions: Object.fromEntries(
      Object.entries(metadata.versions).filter(([version]) => isOldEnough(version)),
    ),
    'dist-tags': Object.fromEntries(
      Object.entries(metadata['dist-tags']).filter(([, version]) => isOldEnough(version)),
    ),
  };
}

/**
 * Starts the registry on this machine.
 *
 * @param {Date} cutoff - the moment after which no version exists for it.
 * @returns {Promise<import('node:http').Server>} the listening server.
 */
async function startAgedRegistry(cutoff) {
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    void (async () => {
      const packageName = decodeURIComponent((request.url ?? '/').slice(1));
      const answer = await fetch(`${npmRegistry}/${encodeURIComponent(packageName)}`);
      response.statusCode = answer.status;
      const body = await answer.json();
      response.end(JSON.stringify(answer.ok ? leaveOutYoungVersions(body, cutoff) : body));
    })().catch((error) => {
      response.statusCode = 502;
      response.end(JSON.stringify({ error: String(error) }));
    });
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return server;
}

/**
 * Copies a package's dependencies into a workspace of the scratch project. The server's link to the SDK stays: Yarn
 * records it too, and calls a lockfile without it out of date. Yarn records its path from the project's root, one folder
 * above the workspace, so the link gets one more step up here and is then recorded as the server names it.
 *
 * @param {string} packagePath - the generated package.
 * @param {string} workspacePath - the workspace to create.
 */
function writeWorkspace(packagePath, workspacePath) {
  const { name, version, dependencies, devDependencies, optionalDependencies } = JSON.parse(
    readFileSync(join(packagePath, 'package.json'), 'utf8'),
  );
  const manifest = { name, version, dependencies, devDependencies, optionalDependencies };
  mkdirSync(workspacePath, { recursive: true });
  const text = JSON.stringify(manifest).replaceAll('"link:', '"link:../');
  writeFileSync(join(workspacePath, 'package.json'), text);
}

const { minimumReleaseAge } = parse(
  readFileSync(join(repositoryRoot, 'pnpm-workspace.yaml'), 'utf8'),
);
const cutoff = new Date(Date.now() - minimumReleaseAge * 60_000);
const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-yarn-lockfile-'));
const registry = await startAgedRegistry(cutoff);
try {
  const sdkPath = await buildMcpSdk(repositoryRoot, scratchRoot, 'yarn');
  // Two folders deep, so that the link leads to an empty folder of the scratch root.
  const project = join(scratchRoot, 'lockfile/linked/project');
  writeWorkspace(sdkPath, join(project, 'sdk'));
  writeWorkspace(join(sdkPath, 'packages/mcp-server'), join(project, 'server'));
  writeFileSync(
    join(project, 'package.json'),
    JSON.stringify({ name: 'seed', private: true, workspaces: ['sdk', 'server'] }),
  );
  const status = await new Promise((resolve) => {
    spawn('yarn', ['install', '--ignore-scripts', '--non-interactive'], {
      cwd: project,
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: {
        ...new EnvService().resolveProcessEnvironment(),
        YARN_REGISTRY: `http://127.0.0.1:${String(registry.address().port)}`,
        // A cache of its own: nothing that this machine already holds is chosen.
        YARN_CACHE_FOLDER: join(scratchRoot, 'yarn-cache'),
      },
    }).on('close', resolve);
  });
  if (status !== 0) {
    throw new Error(`yarn install exited ${String(status)}`);
  }
  // Yarn writes the line ends of the machine.
  const lockfile = readFileSync(join(project, 'yarn.lock'), 'utf8').replaceAll('\r\n', '\n');
  writeFileSync(join(repositoryRoot, mcpYarnLockfile), lockfile);
  console.log(`${mcpYarnLockfile}: no version younger than ${cutoff.toISOString()}`);
} finally {
  registry.close();
  rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
