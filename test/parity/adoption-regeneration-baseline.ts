import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { createStainlexCore } from '@stainlex/core';
import { DiagnosticCollector, diagnosticCatalogue, FailOnThreshold } from '@stainlex/diagnostics';
import { YamlSourceService } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { parseDocument } from 'yaml';

import { pythonProjectManifestPath } from '../../packages/release/src/constants/implicit-version-files.constant.js';
import { releaseConfigFileName } from '../../packages/release/src/constants/release-files.constant.js';
import { ExtraFilesUpdaterService } from '../../packages/release/src/services/extra-files-updater.service.js';
import { ImplicitVersionFilesService } from '../../packages/release/src/services/implicit-version-files.service.js';
import { ReleaseConfigService } from '../../packages/release/src/services/release-config.service.js';
import { ReleaseJsonService } from '../../packages/release/src/services/release-json.service.js';
import type { IAdoptionInputs } from './interfaces/i-adoption-inputs.js';
import type { IAdoptionRegenerationFixture } from './interfaces/i-adoption-regeneration-fixture.js';
import { repositoryRoot } from './parity-run-support.js';

/**
 * Reads a fixture's pinned spec and config, both their own bytes: what G0, adopt, the rebuild and
 * every regeneration are built from.
 *
 * @param fixture - the fixture.
 * @returns their texts.
 */
export function readPinnedInputs(fixture: IAdoptionRegenerationFixture): IAdoptionInputs {
  return {
    specText: readFileSync(join(repositoryRoot, fixture.specPath), 'utf8'),
    configText: readFileSync(join(repositoryRoot, fixture.configPath), 'utf8'),
  };
}

/**
 * Reads the released version from a tree's `.release-please-manifest.json`.
 *
 * @param tree - the tree.
 * @returns the version of its root package.
 */
export function readManifestVersion(tree: string): string {
  const version: unknown = parseDocument(
    readFileSync(join(tree, '.release-please-manifest.json'), 'utf8'),
  ).get('.');
  if (typeof version !== 'string') {
    throw new Error(`${tree} has no root package version in its manifest`);
  }
  return version;
}

/**
 * Builds G0's tree: stainlex's own build of the pinned inputs through core, with its first version
 * replaced by the manifest's in every file that carries it.
 *
 * @param directory - where the export and the build go.
 * @param inputs - the pinned spec and config.
 * @param fixture - the target to write, and the `--target` selection the build takes (D110).
 * @returns the built tree.
 * @throws Error when the build wrote no tree for the target.
 */
export async function buildBaseline(
  directory: string,
  inputs: IAdoptionInputs,
  fixture: Pick<IAdoptionRegenerationFixture, 'target' | 'selectedTargets'>,
): Promise<string> {
  const { target } = fixture;
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'openapi.yml'), inputs.specText);
  writeFileSync(join(directory, 'stainless.yml'), inputs.configText);
  const outputRoot = join(directory, 'output');
  const outcome = await createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  }).build({
    startDirectory: directory,
    configOverride: 'stainless.yml',
    specOverrides: ['openapi.yml'],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.never,
    isTestStepSkipped: true,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
    scratchOutputRoot: outputRoot,
    selectedTargets: fixture.selectedTargets,
  });
  if (!outcome.writtenTargets.some((written) => written.target === target)) {
    throw new Error(`the baseline build wrote no ${target} SDK`);
  }
  return join(outputRoot, target);
}

/**
 * Writes the released version into G0's tree wherever the pinned release config puts it, as T1's
 * release-managed paths take the manifest's version (`AdoptionReleasePathService`), with the release
 * package's own services: the files the `release-type` bumps with no `extra-files` entry
 * (`ImplicitVersionFilesService`: `package.json` for `node`, `pyproject.toml` and every `version.py`
 * for `python`, nothing for `go`), then each `extra-files` entry G0 holds (`ExtraFilesUpdaterService`:
 * a string entry's marked lines, so hypeman-ts's `src/version.ts` `VERSION`, hypeman-go's
 * `internal/version.go` `PackageVersion` and its README's marked block). An entry with no marked line
 * keeps stainlex's first version, as T1's does (`Release/ExtraFileNotUpdated`). The pinned configs
 * hold no `version-file`, which the release package does not read.
 *
 * @param g0Tree - G0's tree.
 * @param pinnedTree - the pinned tree, whose `release-please-config.json` names the files.
 * @param version - the released version.
 * @returns the paths that took the version, sorted.
 * @throws Error when no file took it.
 */
export function writeReleasedVersion(
  g0Tree: string,
  pinnedTree: string,
  version: string,
): string[] {
  const json = new ReleaseJsonService();
  const yamlSources = new YamlSourceService();
  const extraFilesUpdater = new ExtraFilesUpdaterService(json, yamlSources);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const { releaseType, extraFiles } = new ReleaseConfigService(json, yamlSources).read(
    readFileSync(join(pinnedTree, releaseConfigFileName), 'utf8'),
    releaseConfigFileName,
    collector,
  );
  const readG0 = (path: string): IOutputFile[] =>
    existsSync(join(g0Tree, path))
      ? [{ path, content: readFileSync(join(g0Tree, path), 'utf8') }]
      : [];
  const g0Files = readdirSync(g0Tree, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(g0Tree, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  const implicitFiles = new ImplicitVersionFilesService(json, extraFilesUpdater);
  const candidatePaths = implicitFiles.listCandidatePaths(
    releaseType,
    readG0(pythonProjectManifestPath)[0]?.content ?? null,
    g0Files,
  );
  const written = new Map(
    implicitFiles
      .update(releaseType, candidatePaths.flatMap(readG0), version)
      .map(({ path, content }) => [path, content]),
  );
  for (const extraFile of extraFiles) {
    const path = typeof extraFile === 'string' ? extraFile : extraFile.path;
    for (const file of readG0(path)) {
      const before = written.get(path) ?? file.content;
      const after = extraFilesUpdater.update(extraFile, before, version, collector);
      if (after !== file.content) {
        written.set(path, after);
      }
    }
  }
  if (written.size === 0) {
    throw new Error(`no file of ${g0Tree} took the released version ${version}`);
  }
  for (const [path, content] of written) {
    writeFileSync(join(g0Tree, path), content);
  }
  return [...written.keys()].sort();
}
