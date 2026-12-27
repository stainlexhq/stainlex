// Reads the key lists of the feature pages' front-matter, `wiki/02-spec/f*.md`.
//
// Shared by `generate-key-ownership.mjs`, which writes the ownership table from them, and
// `check-stainlex-key-sets.mjs`, which compares them with the code's key sets, so both read the
// front-matter identically.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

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
 * Reads every feature page's ownership row, in page-name order.
 *
 * @param {string} specDirectory the `wiki/02-spec` directory
 * @returns {Promise<{ feature: string, phase: number, keyPatterns: string[], stainlexKeyPatterns: string[] }[]>}
 *   one row per feature page, including pages that own no key
 */
export async function readFeatureOwnershipRows(specDirectory) {
  const pageNames = (await readdir(specDirectory))
    .filter((name) => featurePagePattern.test(name))
    .sort();

  return Promise.all(
    pageNames.map(async (pageName) =>
      readOwnership(await readFile(join(specDirectory, pageName), 'utf8')),
    ),
  );
}
