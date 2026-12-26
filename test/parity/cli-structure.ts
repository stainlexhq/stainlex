import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

import { parse } from 'yaml';

import type { ICliStructure } from './interfaces/i-cli-structure.js';

/** The files of `pkg/cmd` that every CLI has, whatever its API; any other is a resource's. */
const commandSupportStems: readonly string[] = [
  'clientoptions',
  'cmd',
  'cmdutil',
  'cmdutil_save',
  'cmdutil_unix',
  'cmdutil_windows',
  'flagoptions',
  'suggest',
  'version',
];

/** The folder of each kind of file that has an area of its own. */
const workflowDirectory = '.github/workflows/';
const scriptDirectory = 'scripts/';

/** The first line of a file Stainless generates again on each build. */
const generatedBanner = 'File generated from our OpenAPI spec by Stainless';

/**
 * Names a file by its place in the structure, so that two CLIs of different APIs compare: the program's
 * folder, a resource's commands and their tests, and the runtime's own tests each have one name.
 *
 * @param path - the file's path in the CLI, POSIX.
 * @returns its structural name.
 */
export function toStructuralName(path: string): string {
  if (/^cmd\/[^/]+\/main\.go$/u.test(path)) {
    return 'cmd/<binary>/main.go';
  }
  const [, stem, testSuffix = ''] = /^pkg\/cmd\/([^/]+?)(_test)?\.go$/u.exec(path) ?? [];
  if (stem !== undefined && !commandSupportStems.includes(stem)) {
    return `pkg/cmd/<resource>${testSuffix}.go`;
  }
  return path.endsWith('_test.go') ? '<runtime tests>' : path;
}

/**
 * Lists a CLI's files.
 *
 * @param directory - the CLI's root.
 * @returns their POSIX paths, sorted.
 */
export function listCliFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

/**
 * Drops the commands a vendor added to a pinned CLI by hand: files of `pkg/cmd` without the generator's
 * banner that are not the runtime's (appendix A.12).
 *
 * @param directory - the pinned CLI's root.
 * @param paths - its files.
 * @returns the generated ones.
 */
export function withoutHandWrittenCommands(directory: string, paths: readonly string[]): string[] {
  return paths.filter((path) => {
    const stem = basename(path).replace(/(?:_test)?\.go$/u, '');
    return (
      !path.startsWith('pkg/cmd/') ||
      commandSupportStems.includes(stem) ||
      readFileSync(join(directory, path), 'utf8').slice(0, 200).includes(generatedBanner)
    );
  });
}

/** Reads the names of the root command's flags, in order, from `pkg/cmd/cmd.go`. */
function readGlobalFlags(source: string): string[] {
  const [, block] = /^\t\tFlags: \[\]cli\.Flag\{\r?\n(.*?)^\t\t\},?\r?$/msu.exec(source) ?? [];
  if (block === undefined) {
    throw new Error('pkg/cmd/cmd.go has no list of global flags where the root command has it');
  }
  return [...block.matchAll(/^\t{4}Name:\s+"([^"]+)"/gmu)].map(([, name = '']) => name);
}

/** Lists the keys of a YAML mapping, or of every mapping in a list of them. */
function listBlockKeys(block: unknown): string[] {
  const mappings: unknown[] = Array.isArray(block) ? block : [block];
  return mappings.flatMap((mapping) =>
    typeof mapping === 'object' && mapping !== null ? Object.keys(mapping) : [],
  );
}

/** Lists the top-level keys of `.goreleaser.yml`, and each block's own keys under its name. */
function readReleaseKeys(source: string): string[] {
  const config = parse(source) as Readonly<Record<string, object | string | number>>;
  return Object.entries(config).flatMap(([key, block]) => [
    key,
    ...listBlockKeys(block).map((blockKey) => `${key}.${blockKey}`),
  ]);
}

/** Each name once, sorted. */
const toSortedSet = (names: readonly string[]): string[] => [...new Set(names)].sort();

/**
 * Reads a CLI's structure from its files.
 *
 * @param directory - the CLI's root.
 * @param paths - the files to count, POSIX.
 * @returns the names; only the flags keep the order they are declared in.
 */
export function readCliStructure(directory: string, paths: readonly string[]): ICliStructure {
  const readText = (path: string): string => readFileSync(join(directory, path), 'utf8');
  const listUnder = (folder: string): string[] =>
    paths.filter((path) => path.startsWith(folder)).map((path) => path.slice(folder.length));
  return {
    files: toSortedSet(
      paths
        .filter((path) => !path.startsWith(workflowDirectory) && !path.startsWith(scriptDirectory))
        .map(toStructuralName),
    ),
    globalFlags: readGlobalFlags(readText('pkg/cmd/cmd.go')),
    releaseKeys: toSortedSet(readReleaseKeys(readText('.goreleaser.yml'))),
    workflows: listUnder(workflowDirectory),
    scripts: listUnder(scriptDirectory),
  };
}
