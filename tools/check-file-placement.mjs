#!/usr/bin/env node
// Enforces where a generator-source file lives, from what its name says it is, what a target
// package may import (the SDK model, the writer kit and another target's `/naming` subpath), and that
// `artefacts` imports no target.
//
// This is a harness rule, not a taste rule. An agent asked to "add a service" has to guess where it
// goes unless something tells it, and a guess that passes review once becomes the precedent for the
// next twenty. Naming the folder for every suffix removes the guess, and checking it mechanically
// removes the drift. The table below is the one in code-conventions-v1.md §1; this script only reads
// it back.
//
// Scope is every `packages/*/src`, `packages/targets/*/src` and `apps/*/src`.
// `packages/targets/*/runtime` is exempt from the placement table on purpose: those files are copied
// verbatim into customers' SDKs and follow the shape of Stainless's published SDKs, so generator
// placement rules would break users (conventions §0). The one rule that does bind them is the
// reverse of the target rule: a runtime file ships alone, so it may not import generator code.
// `packages/targets/*/conformance` (the target's conformance driver template, M2a) follows the same
// runtime rule, because the driver is compiled beside a generated SDK where `@stainlex/*` does not
// exist; its specs are exempt, as under `src/`.
//
// `packages/artefacts` writes the files beside an SDK's source for every target, so it reads a
// target's rules only through `ILanguageProfile` (M4) and imports no target package. Its specs may
// still build a target to test against, but only through that target's `src/test-support/`.
// A target's `src/test-support/` holds only `*.spec-support.ts` files: test code, exempt from the
// placement and target rules as a spec is, and never imported by a target's production code.
//
// Usage: node tools/check-file-placement.mjs [--root <dir>]   (default: the repository)
// Output: one `<relative path>: <rule>` line per violation on stdout; exit 1 if there are any.

import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import process from 'node:process';
import {
  findImportSpecifiers,
  isRelativeImportOutside,
  resolveProjectRoot,
  toRelativePath,
  walk,
} from './lib/source-walk.mjs';

const projectRoot = resolveProjectRoot();

/**
 * What each filename suffix means and the folder that meaning belongs in.
 *
 * Add a row here rather than inventing a folder in a pull request — this table is the definition.
 * The three adapter rows are the role nouns the conventions page names as examples
 * (`typescript.writer.ts`, `prism.mock-server.ts`, `env-secret.provider.ts`); a new role noun is a
 * new row, as `system.clock.ts`, `crypto.random.ts`, `prettier.formatter.ts` and
 * `node.file-system.ts` (the `IClock`, `IRandom`, `IFormatter` and `IFileSystem` adapters) are,
 * `node.remote-document-fetcher.ts` (the `IRemoteDocumentFetcher` adapter, M1a) and
 * `node.file-watcher.ts` (the `IFileWatcher` adapter behind `lint --watch`, M1a) and
 * `node.scripted-server.ts` (the `IScriptedServer` adapter of the conformance harness, M2a) and
 * `typescript.conformance-driver.ts` (a target's `IConformanceDriver`, M2a) and
 * `child-process.driver-runner.ts` (core's `IDriverRunner` adapter, M2a) and
 * `typescript.language-profile.ts` (a target's `ILanguageProfile`, M4) and
 * `local.git-host.ts` (the `IGitHost` adapter for a laptop with no forge, M6b) and
 * `npm.registry-publisher.ts` (an `IRegistryPublisher` adapter, M6b task 579) and
 * `gitlab.review-request-host.ts` (an `IReviewRequestHost` adapter, M6b task 593) and
 * `typescript.test-value-type-reader.ts` (a target's `ITestValueTypeReader`, M5 task 473) and
 * `typescript.merge-grammar.ts` (an `IMergeGrammar` of the AST merge, M6 task 561) and
 * `node.http-requester.ts`, `node.slack-notifier.ts`, `file.monitor-state-store.ts`, `deno.script-sandbox.ts` and
 * `node.timer.ts` (the monitor's adapters behind its ports, F48 task 905) and
 * `file.run-report-store.ts` (the `IRunReportStore` adapter, M16 task 1005).
 * `file.run-history-store.ts` (the `IRunHistoryStore` adapter, M17 task 1210).
 * `no.run-lease.ts` (the `IRunLease` that always grants, M16 task 1008).
 * `ajv-compiling.validator-source.ts` and `precompiled.validator-source.ts` (the monitor's `ISchemaValidatorSource`,
 * M16 task 1006).
 * `process.runner-environment.ts` and `worker-binding.runner-environment.ts` (the serverless runners'
 * `IRunnerEnvironment`, M16 task 1009).
 * `openapi-to-postman.collection-converter.ts` (the `ICollectionConverter` adapter of `@stainlex/postman`, F49 task 1401).
 * `slack.alert-channel.ts` (an `IAlertChannel` adapter of the monitor's alert fan-out, M17 task 1204).
 * `node-sqlite.status-database.ts`, `folder.publish-target.ts`, `smtp.status-mailer.ts`, `github.sign-in-method.ts`,
 * `slack.team-alerter.ts` and `node.dns-lookup.ts` (the status page's adapters behind its ports, F50 task 1720).
 * `node.host-disk.ts` (the `IHostDisk` of `status doctor`, F50 task 1774).
 * `web-crypto.secret-source.ts` (the `ISecretSource` of the status page, F50 task 1746).
 * `*.spec-support.ts` holds fixtures shared by specs, and sits in `services/` beside the specs that
 * load it.
 */
const folderBySuffix = [
  { suffix: '.service.ts', folder: 'services' },
  { suffix: '.writer.ts', folder: 'services' },
  { suffix: '.mock-server.ts', folder: 'services' },
  { suffix: '.provider.ts', folder: 'services' },
  { suffix: '.clock.ts', folder: 'services' },
  { suffix: '.random.ts', folder: 'services' },
  { suffix: '.formatter.ts', folder: 'services' },
  { suffix: '.file-system.ts', folder: 'services' },
  { suffix: '.remote-document-fetcher.ts', folder: 'services' },
  { suffix: '.file-watcher.ts', folder: 'services' },
  { suffix: '.scripted-server.ts', folder: 'services' },
  { suffix: '.conformance-driver.ts', folder: 'services' },
  { suffix: '.driver-runner.ts', folder: 'services' },
  { suffix: '.language-profile.ts', folder: 'services' },
  { suffix: '.git-host.ts', folder: 'services' },
  { suffix: '.registry-publisher.ts', folder: 'services' },
  { suffix: '.review-request-host.ts', folder: 'services' },
  { suffix: '.surface-reader.ts', folder: 'services' },
  { suffix: '.compatibility-rules.ts', folder: 'services' },
  { suffix: '.test-value-type-reader.ts', folder: 'services' },
  { suffix: '.merge-grammar.ts', folder: 'services' },
  { suffix: '.http-requester.ts', folder: 'services' },
  { suffix: '.slack-notifier.ts', folder: 'services' },
  { suffix: '.alert-channel.ts', folder: 'services' },
  { suffix: '.monitor-state-store.ts', folder: 'services' },
  { suffix: '.monitor-file-source.ts', folder: 'services' },
  { suffix: '.run-report-store.ts', folder: 'services' },
  { suffix: '.run-history-store.ts', folder: 'services' },
  { suffix: '.run-lease.ts', folder: 'services' },
  { suffix: '.script-sandbox.ts', folder: 'services' },
  { suffix: '.timer.ts', folder: 'services' },
  { suffix: '.validator-source.ts', folder: 'services' },
  { suffix: '.runner-environment.ts', folder: 'services' },
  { suffix: '.collection-converter.ts', folder: 'services' },
  { suffix: '.status-database.ts', folder: 'services' },
  { suffix: '.publish-target.ts', folder: 'services' },
  { suffix: '.status-mailer.ts', folder: 'services' },
  { suffix: '.sign-in-method.ts', folder: 'services' },
  { suffix: '.team-alerter.ts', folder: 'services' },
  { suffix: '.dns-lookup.ts', folder: 'services' },
  { suffix: '.host-disk.ts', folder: 'services' },
  { suffix: '.secret-source.ts', folder: 'services' },
  { suffix: '.spec-support.ts', folder: 'services' },
  { suffix: '.port.ts', folder: 'ports' },
  { suffix: '.enum.ts', folder: 'enums' },
  { suffix: '.exception.ts', folder: 'exceptions' },
  { suffix: '.schema.ts', folder: 'schemas' },
  { suffix: '.constant.ts', folder: 'constants' },
];

/** Files that belong directly in a package's `src/` root, because they describe the package. */
const packageRootFiles = [
  { matches: (fileName) => fileName.endsWith('.module.ts'), label: '*.module.ts' },
  { matches: (fileName) => fileName === 'index.ts', label: 'index.ts' },
];

/** Interfaces are named `i-thing.ts` rather than by suffix, so they get their own rule. */
const interfaceFolder = 'interfaces';

/**
 * The only stainlex packages a target writer may import. Third-party packages and node built-ins are
 * allowed besides these, along with the target's own files.
 *
 * A target is the one place language-specific knowledge lives, and it reads only the SDK model. If it
 * could import the config reader, the spec loader or the pipeline, it could read `stainless.yml` or
 * the spec behind the SDK model's back, and every target would drag the whole generator with it
 * (architecture-v2). A third-party package such as a formatter carries no generator knowledge, so it
 * is the target's own business; it must still be declared in the target's package.json.
 */
const targetAllowedPackages = ['@stainlex/sdk-model', '@stainlex/writer-kit'];

/**
 * The one part of another target a target may import: its naming subpath, such as
 * `@stainlex/target-go/naming` (M8 task 711, D170). A dependent target (the CLI over the Go SDK, F30)
 * must name what the target it depends on wrote, so it reuses that target's naming rules rather than
 * copying them; the target's root, its writer and its pipeline stay out of reach. `@stainlex/sdk-json`
 * is built by core, never read by a target, so it stays refused.
 */
const targetNamingSubpathPattern = /^@stainlex\/target-[a-z]+\/naming$/u;

/**
 * The target packages with no language profile (M20 R56): they render from the SDK model and SDKJSON
 * alone, so they may not import even another target's naming subpath.
 */
const nonLanguageTargetPackagePaths = ['packages/targets/docs', 'packages/targets/openapi'];

/** The scope every stainlex package is published under. */
const generatorPackageScope = '@stainlex/';

/** A package's source: `packages/<pkg>/src`, `packages/targets/<target>/src` or `apps/<app>/src`. */
const sourcePathPattern = /^(?:packages\/targets\/[^/]+|packages\/[^/]+|apps\/[^/]+)\/src\/(.+)$/;
const targetSourcePathPattern = /^(packages\/targets\/[^/]+)\/src\//;
// A target's, the monitor's or a status package's test code, which the specs of other packages may build the package through.
const targetTestSupportPathPattern =
  /^packages\/(?:targets\/[^/]+|monitor|status|status-server)\/src\/test-support\//;
/** The one kind of file a target's `src/test-support/` holds. */
const specSupportSuffix = '.spec-support.ts';
/** The package that must not import a target, and the prefix every target package's name has. */
const artefactsSourcePath = 'packages/artefacts/src/';
const targetPackagePrefix = '@stainlex/target-';
const targetsPath = 'packages/targets/';
// Group 1 is the tree's own path, whose last segment names it (`runtime`, `conformance` or `sandbox`). The monitor's
// `sandbox/` holds the scripts the Deno sandbox runs, which have no `@stainlex/*` beside them.
const shippedTreePathPattern =
  /^(packages\/(?:targets\/[^/]+\/(?:runtime|conformance)|monitor\/sandbox))\//;
// Scripts a status package sends to a reader's browser (F50, task 1737): each file stands in `browser/`.
const browserSourcePathPattern = /^(packages\/status(?:-server)?\/src)\/browser\//;
/**
 * What the admin's script takes from another package: the rules by which the public page draws an incident, so that the
 * preview and the page cannot differ. Only the admin's, because readers of the public page never load it.
 */
const sharedPreviewRules = {
  sourcePath: 'packages/status-server/src',
  specifier: '@stainlex/status/preview',
};
// `.fixtures` holds the conformance SDKs built from `packages/conformance/fixtures/` (D78): generated
// output, not generator source.
const skippedDirectories = new Set(['node_modules', 'dist', '.fixtures']);

/**
 * Returns the placement violation for a file, if any.
 *
 * @param {string} fileName the file's own name
 * @param {string} parentFolder the folder directly containing it
 * @param {boolean} atPackageRoot whether the file sits directly in the package's `src/`
 * @returns {string | null} the rule that was broken, or null
 */
function findPlacementViolation(fileName, parentFolder, atPackageRoot) {
  const rule = folderBySuffix.find((candidate) => fileName.endsWith(candidate.suffix));

  if (rule !== undefined && parentFolder !== rule.folder) {
    return `*${rule.suffix} belongs in ${rule.folder}/`;
  }

  if (fileName.startsWith('i-') && parentFolder !== interfaceFolder) {
    return `i-*.ts belongs in ${interfaceFolder}/`;
  }

  const rootFile = packageRootFiles.find((candidate) => candidate.matches(fileName));

  if (rootFile !== undefined && !atPackageRoot) {
    return `${rootFile.label} belongs in the package's src/ root`;
  }

  return null;
}

/**
 * Returns the violation for one import specifier written inside a target package.
 *
 * @param {string} specifier the module specifier as written
 * @param {string} importingPath repo-relative path of the importing file
 * @param {string} targetPackagePath repo-relative path of the target package, e.g. `packages/targets/typescript`
 * @returns {string | null} the rule that was broken, or null
 */
function findTargetImportViolation(specifier, importingPath, targetPackagePath) {
  if (specifier.startsWith('.')) {
    return findTargetRelativeImportViolation(specifier, importingPath, targetPackagePath);
  }

  if (!specifier.startsWith(generatorPackageScope)) {
    return null;
  }

  const packageName = specifier.split('/').slice(0, 2).join('/');

  if (nonLanguageTargetPackagePaths.includes(targetPackagePath)) {
    return targetAllowedPackages.includes(packageName)
      ? null
      : `a target with no language profile may import only ${targetAllowedPackages.join(', ')} of the stainlex packages, not '${specifier}' (R56)`;
  }

  return targetAllowedPackages.includes(packageName) || targetNamingSubpathPattern.test(specifier)
    ? null
    : `a target may import only ${targetAllowedPackages.join(', ')} and a target's /naming subpath of the stainlex packages, not '${specifier}'`;
}

/**
 * Returns the violation for one relative import written inside a target package: it must stay in
 * the package, and only test code may reach the target's `src/test-support/`.
 *
 * @param {string} specifier the relative module specifier as written
 * @param {string} importingPath repo-relative path of the importing file
 * @param {string} targetPackagePath repo-relative path of the target package
 * @returns {string | null} the rule that was broken, or null
 */
function findTargetRelativeImportViolation(specifier, importingPath, targetPackagePath) {
  if (isRelativeImportOutside(specifier, importingPath, targetPackagePath)) {
    return `a target may not import outside its own package, not '${specifier}'`;
  }

  const resolved = posix.normalize(posix.join(posix.dirname(importingPath), specifier));

  return targetTestSupportPathPattern.test(resolved) && !isTestFile(importingPath)
    ? `a target's production code may not import its test support, not '${specifier}'`
    : null;
}

/**
 * Tells whether a file is test code: a spec, or a spec's shared support.
 *
 * @param {string} path repo-relative path of the file
 * @returns {boolean} true for `*.spec.ts` and `*.spec-support.ts`
 */
function isTestFile(path) {
  return path.endsWith('.spec.ts') || path.endsWith('.spec-support.ts');
}

/**
 * Returns the violation for one import specifier written inside `packages/artefacts`.
 *
 * @param {string} specifier the module specifier as written
 * @param {string} importingPath repo-relative path of the importing file
 * @returns {string | null} the rule that was broken, or null
 */
function findArtefactsImportViolation(specifier, importingPath) {
  if (specifier.startsWith(targetPackagePrefix)) {
    return `artefacts may not import a target package, not '${specifier}'`;
  }

  if (!specifier.startsWith('.')) {
    return null;
  }

  const resolved = posix.normalize(posix.join(posix.dirname(importingPath), specifier));

  if (!resolved.startsWith(targetsPath)) {
    return null;
  }

  return isTestFile(importingPath) && targetTestSupportPathPattern.test(resolved)
    ? null
    : `artefacts may reach a target only from a spec, through its test support, not '${specifier}'`;
}

/**
 * Returns every artefacts import violation in one file of `packages/artefacts/src`, a spec included.
 *
 * @param {string} absolutePath the file to check
 * @param {string} path its repo-relative path
 * @returns {Promise<string[]>} `<path>: <rule>` lines
 */
async function findArtefactsViolations(absolutePath, path) {
  const source = await readFile(absolutePath, 'utf8');

  return findImportSpecifiers(source)
    .map((specifier) => findArtefactsImportViolation(specifier, path))
    .filter((violation) => violation !== null)
    .map((violation) => `${path}: ${violation}`);
}

/**
 * Returns every violation in one source file.
 *
 * @param {string} absolutePath the file to check
 * @param {string} path its repo-relative path
 * @param {RegExpExecArray} sourceMatch the match of `sourcePathPattern`, whose group is the path inside `src/`
 * @returns {Promise<string[]>} `<path>: <rule>` lines
 */
async function findViolations(absolutePath, path, sourceMatch) {
  const segments = path.split('/');
  const fileName = segments[segments.length - 1];
  const parentFolder = segments[segments.length - 2];
  const atPackageRoot = !sourceMatch[1].includes('/');
  const found = [];
  const placementViolation = findPlacementViolation(fileName, parentFolder, atPackageRoot);

  if (placementViolation !== null) {
    found.push(`${path}: ${placementViolation}`);
  }

  const target = targetSourcePathPattern.exec(path);

  if (target === null) {
    return found;
  }

  const source = await readFile(absolutePath, 'utf8');

  for (const specifier of findImportSpecifiers(source)) {
    const importViolation = findTargetImportViolation(specifier, path, target[1]);

    if (importViolation !== null) {
      found.push(`${path}: ${importViolation}`);
    }
  }

  return found;
}

/**
 * Returns every violation in one SDK runtime or conformance driver file.
 *
 * A runtime file is copied into a customer's SDK, and a conformance driver file is compiled beside a
 * generated SDK. In both places `@stainlex/*` does not exist and the rest of this repository is not
 * present. One import of generator code would break every SDK the target writes, and only at the
 * customer's build or the conformance run.
 *
 * @param {string} absolutePath the file to check
 * @param {string} path its repo-relative path
 * @param {RegExpExecArray} treeMatch the match of `shippedTreePathPattern`, whose first group is the tree's path
 * @returns {Promise<string[]>} `<path>: <rule>` lines
 */
async function findShippedTreeViolations(absolutePath, path, treeMatch) {
  const treePath = treeMatch[1];
  const treeName = posix.basename(treePath);
  const source = await readFile(absolutePath, 'utf8');
  const found = [];

  for (const specifier of findImportSpecifiers(source)) {
    if (specifier.startsWith('@stainlex/')) {
      found.push(`${path}: a ${treeName} file may not import generator code, not '${specifier}'`);
    } else if (isRelativeImportOutside(specifier, path, treePath)) {
      found.push(
        `${path}: a ${treeName} file may not import outside its own ${treeName}/ tree, not '${specifier}'`,
      );
    }
  }

  return found;
}

/**
 * Returns every import violation in one file of a status package's `src/browser/`; a spec is exempt.
 *
 * Such a file is bundled into a script that every reader loads, so whatever it imports is sent along, and nothing of a
 * server exists there. It may import its own folder and the package's `interfaces/`, which leave no code behind; the admin's
 * also {@link sharedPreviewRules}.
 *
 * @param {string} absolutePath the file to check
 * @param {string} path its repo-relative path
 * @param {string} sourcePath the package's `src/` folder
 * @returns {Promise<string[]>} `<path>: <rule>` lines
 */
async function findBrowserViolations(absolutePath, path, sourcePath) {
  const allowedPaths = [`${sourcePath}/browser/`, `${sourcePath}/interfaces/`];
  const source = await readFile(absolutePath, 'utf8');
  const isSharedPreview = (specifier) =>
    sourcePath === sharedPreviewRules.sourcePath && specifier === sharedPreviewRules.specifier;

  return findImportSpecifiers(source)
    .filter((specifier) => !isSharedPreview(specifier))
    .filter((specifier) => {
      const resolved = posix.normalize(posix.join(posix.dirname(path), specifier));
      return !specifier.startsWith('.') || !allowedPaths.some((it) => resolved.startsWith(it));
    })
    .map(
      (specifier) =>
        `${path}: a browser file may import only browser/ and interfaces/ of its package, not '${specifier}'`,
    );
}

const violations = [];

for (const directory of ['packages', 'apps']) {
  for await (const absolutePath of walk(join(projectRoot, directory), skippedDirectories)) {
    const path = toRelativePath(projectRoot, absolutePath);

    if (!path.endsWith('.ts')) {
      continue;
    }

    const treeMatch = shippedTreePathPattern.exec(path);
    // A conformance spec runs in the workspace, never beside an SDK, so it may import the runtime
    // classes it tests against. Runtime specs stay checked, as they always were.
    const isConformanceSpec =
      treeMatch !== null &&
      posix.basename(treeMatch[1]) === 'conformance' &&
      path.endsWith('.spec.ts');

    if (treeMatch !== null) {
      if (!isConformanceSpec) {
        violations.push(...(await findShippedTreeViolations(absolutePath, path, treeMatch)));
      }
      continue;
    }

    if (path.startsWith(artefactsSourcePath)) {
      violations.push(...(await findArtefactsViolations(absolutePath, path)));
    }

    const browserMatch = browserSourcePathPattern.exec(path);

    if (browserMatch !== null && !path.endsWith('.spec.ts')) {
      violations.push(...(await findBrowserViolations(absolutePath, path, browserMatch[1])));
    }

    const sourceMatch = sourcePathPattern.exec(path);

    const isTargetTestSupport = targetTestSupportPathPattern.test(path);

    if (isTargetTestSupport && !path.endsWith(specSupportSuffix)) {
      violations.push(
        `${path}: a target's src/test-support/ holds only *${specSupportSuffix} files`,
      );
      continue;
    }

    // A spec sits beside whatever it tests, so its own name says nothing about placement, and it
    // may import test tooling that a target's product code may not. A target's test support is
    // the same kind of file, gathered in one folder.
    if (sourceMatch === null || path.endsWith('.spec.ts') || isTargetTestSupport) {
      continue;
    }

    violations.push(...(await findViolations(absolutePath, path, sourceMatch)));
  }
}

if (violations.length > 0) {
  console.log(violations.join('\n'));
  console.log(
    `\n${violations.length} file placement or layering violation(s). The folder for every suffix is in tools/check-file-placement.mjs.`,
  );
  process.exit(1);
}

console.log('File placement and layering rules hold.');
