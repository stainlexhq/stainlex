#!/usr/bin/env node
// Generates `packages/config/src/constants/key-ownership.constant.ts` from the front-matter of the
// feature pages, `wiki/02-spec/f*.md`.
//
// The wiki is the single source of which feature owns which `stainless.yml` key (`verify-wiki.py`
// already holds it to one owner per key). Copying that table into code by hand would let the two
// drift, and a drifted table silently mis-reports keys, which P1 forbids. So the table is generated,
// and `--check` (run by `pnpm harness`) fails when the committed copy no longer matches the wiki.
//
// Usage: node tools/generate-key-ownership.mjs [--check] [--root <dir>]   (default root: the repository)
// Writes the constant, or with --check exits 1 when it is stale.

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { resolveProjectRoot } from './lib/source-walk.mjs';

const projectRoot = resolveProjectRoot();
const isCheck = process.argv.includes('--check');
const specDirectory = join(projectRoot, 'wiki', '02-spec');
const outputPath = 'packages/config/src/constants/key-ownership.constant.ts';
const featurePagePattern = /^f\d+-.+\.md$/;

/**
 * Front-matter entries that are not `stainless.yml` keys, so the config's ownership table leaves them
 * out: the two workspace file names, which F2 owns as files, and OpenAPI `x-*` extensions, which live
 * in the spec rather than the config.
 */
const workspaceFileNames = new Set(['.stainless/workspace.json', 'stainless-workspace.json']);
const openapiExtensionPrefix = 'x-';

/** The same expressions `verify-wiki.py` uses, so both tools read the front-matter identically. */
const idPattern = /^id: (F\d+)/m;
const phasePattern = /^phase: (\d+)/m;
const stainlessKeysPattern = /^stainless_keys:\s*\[(.*?)\]\s*$/ms;
const stainlexKeysPattern = /^stainlex_keys:\s*\[(.*?)\]\s*$/ms;
const listItemPattern = /"([^"]*)"|'([^']*)'|([^,\s][^,]*)/g;

/**
 * Reads one front-matter key list into its config key patterns.
 *
 * @param {string} source the page's text
 * @param {RegExp} listPattern the front-matter line to read, `stainless_keys` or `stainlex_keys`
 * @returns {string[]} the key patterns; OpenAPI extensions and workspace file names are left out
 */
function readKeyPatterns(source, listPattern) {
  const body = listPattern.exec(source)?.[1] ?? '';

  return [...body.matchAll(listItemPattern)]
    .map((match) => (match[1] ?? match[2] ?? match[3]).trim())
    .filter(
      (key) =>
        key !== '' && !workspaceFileNames.has(key) && !key.startsWith(openapiExtensionPrefix),
    );
}

/**
 * Reads one feature page's ownership row.
 *
 * @param {string} source the page's text
 * @returns {{ feature: string, phase: number, keyPatterns: string[], stainlexKeyPatterns: string[] }} the row;
 *   either list may be empty. `stainlexKeyPatterns` are the keys only stainlex honours (origin `stainlex`).
 */
function readOwnership(source) {
  return {
    feature: idPattern.exec(source)[1],
    phase: Number(phasePattern.exec(source)[1]),
    keyPatterns: readKeyPatterns(source, stainlessKeysPattern),
    stainlexKeyPatterns: readKeyPatterns(source, stainlexKeysPattern),
  };
}

/**
 * Finds the ownership conflicts across all pages: a stainlex key that equals a stainless key, and a
 * stainlex key claimed by two pages. Either would let one key have two owners or two origins.
 *
 * @param {{ feature: string, keyPatterns: string[], stainlexKeyPatterns: string[] }[]} rows every page's row
 * @returns {string[]} one message per conflict, empty when there is none
 */
function findOriginConflicts(rows) {
  const stainlessOwners = new Map(
    rows.flatMap((row) => row.keyPatterns.map((pattern) => [pattern, row.feature])),
  );
  const stainlexOwners = new Map();
  const conflicts = [];

  for (const row of rows) {
    for (const pattern of row.stainlexKeyPatterns) {
      if (stainlessOwners.has(pattern)) {
        conflicts.push(
          `${row.feature}: stainlex key \`${pattern}\` equals a stainless key owned by ${stainlessOwners.get(pattern)}.`,
        );
      }
      if (stainlexOwners.has(pattern)) {
        conflicts.push(
          `${row.feature}: stainlex key \`${pattern}\` is already owned by ${stainlexOwners.get(pattern)}.`,
        );
      }
      stainlexOwners.set(pattern, row.feature);
    }
  }

  return conflicts;
}

/**
 * Quotes a string as a single-quoted TypeScript literal.
 *
 * @param {string} value the text to quote
 * @returns {string} the literal
 */
function toLiteral(value) {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

/**
 * Renders the constant file. One feature per line keeps the file inside the 300-line budget, and
 * `prettier-ignore` keeps the formatter from re-wrapping it, so `--check` compares like with like.
 *
 * @param {{ feature: string, phase: number, keyPatterns: string[], stainlexKeyPatterns: string[] }[]} rows ownership rows in feature order
 * @returns {string} the file's text, LF-terminated
 */
function renderConstant(rows) {
  const lines = rows.map((row) => {
    const stainlexPart =
      row.stainlexKeyPatterns.length === 0
        ? ''
        : `, stainlexKeyPatterns: [${row.stainlexKeyPatterns.map(toLiteral).join(', ')}]`;

    return `  { feature: ${toLiteral(row.feature)}, phase: ${row.phase}, keyPatterns: [${row.keyPatterns.map(toLiteral).join(', ')}]${stainlexPart} },`;
  });

  return [
    '// Generated by tools/generate-key-ownership.mjs from the `id`, `phase`, `stainless_keys` and',
    '// `stainlex_keys` front-matter of wiki/02-spec/f*.md. Do not edit: change the wiki, then run',
    '// `node tools/generate-key-ownership.mjs`. `pnpm harness` fails when this file is stale.',
    '',
    "import type { IFeatureKeyOwnership } from '../interfaces/i-feature-key-ownership.js';",
    '',
    '/**',
    ' * Every documented key pattern, grouped by the feature that owns it. `keyPatterns` are `stainless.yml`',
    ' * keys (origin `stainless`); `stainlexKeyPatterns` are keys only stainlex honours (origin `stainlex`).',
    ' *',
    ' * @remarks',
    ' * `*` stands for one name in a user-defined map and `[]` for each item of a sequence. Features that',
    ' * own no config key are left out. `KeyOwnershipRegistryService` flattens this into one entry per',
    ' * pattern.',
    ' */',
    '// prettier-ignore',
    'export const keyOwnership: readonly IFeatureKeyOwnership[] = [',
    ...lines,
    '];',
    '',
  ].join('\n');
}

const pageNames = (await readdir(specDirectory))
  .filter((name) => featurePagePattern.test(name))
  .sort();
const rows = [];

for (const pageName of pageNames) {
  const row = readOwnership(await readFile(join(specDirectory, pageName), 'utf8'));

  if (row.keyPatterns.length > 0 || row.stainlexKeyPatterns.length > 0) {
    rows.push(row);
  }
}

const conflicts = findOriginConflicts(rows);

if (conflicts.length > 0) {
  console.error(conflicts.join('\n'));
  process.exit(1);
}

const expected = renderConstant(rows);
const absoluteOutputPath = join(projectRoot, ...outputPath.split('/'));

if (isCheck) {
  const actual = await readFile(absoluteOutputPath, 'utf8').catch(() => null);

  if (actual !== expected) {
    console.log(
      `${outputPath}: stale against wiki/02-spec front-matter. Run node tools/generate-key-ownership.mjs.`,
    );
    process.exit(1);
  }

  console.log('The key-ownership constant matches the wiki front-matter.');
} else {
  await mkdir(dirname(absoluteOutputPath), { recursive: true });
  await writeFile(absoluteOutputPath, expected);
  console.log(`Wrote ${outputPath} (${rows.length} features).`);
}
