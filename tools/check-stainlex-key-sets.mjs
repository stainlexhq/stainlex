#!/usr/bin/env node
// Fails the build when a feature's `stainlex_keys` front-matter and its key set in code disagree.
//
// A feature that adds stainlex-only keys declares them twice (design D181, section 2.6): in its F-page
// `stainlex_keys` front-matter, which gives the keys an owner, and in
// `packages/config/src/constants/<feature>-stainlex-keys.constant.ts`, which gives them a schema fragment.
// Two declarations drift unless something compares them, and a drifted key is either unowned or unvalidated.
//
// The key set files are TypeScript, so this reads `feature: 'F..'` and each `keyPattern: '..'` from them as
// text; the file shape is fixed by `IStainlexKeySet`.
//
// Usage: node tools/check-stainlex-key-sets.mjs [--root <dir>]   (default root: the repository)
// Output: one line per mismatch on stdout; exit 1 if any.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { readFeatureOwnershipRows } from './lib/feature-key-front-matter.mjs';
import { resolveProjectRoot } from './lib/source-walk.mjs';

const projectRoot = resolveProjectRoot();
const constantsDirectory = join(projectRoot, 'packages', 'config', 'src', 'constants');
const keySetFilePattern = /-stainlex-keys\.constant\.ts$/;
const featurePattern = /feature:\s*'(F\d+)'/;
const exportNamePattern = /export const (\w+)/;
const registryFileName = 'stainlex-key-sets.constant.ts';
const keyPatternPattern = /keyPattern:\s*'([^']+)'/g;

const mismatches = [];

/**
 * Reads the key patterns each feature's key set file defines.
 *
 * @returns {Promise<Map<string, string[]>>} the patterns by feature id; a key set that
 * `stainlex-key-sets.constant.ts` does not name is added to `mismatches`
 */
async function readCodeKeySets() {
  const registrySource = await readFile(join(constantsDirectory, registryFileName), 'utf8').catch(
    () => '',
  );
  const fileNames = (await readdir(constantsDirectory).catch(() => []))
    .filter((name) => keySetFilePattern.test(name))
    .sort();
  const keySets = new Map();

  for (const fileName of fileNames) {
    const source = await readFile(join(constantsDirectory, fileName), 'utf8');
    const feature = featurePattern.exec(source)?.[1] ?? fileName;
    const patterns = [...source.matchAll(keyPatternPattern)].map((match) => match[1]);

    const exportName = exportNamePattern.exec(source)?.[1] ?? fileName;

    if (!new RegExp(`\\b${exportName}\\b`).test(registrySource)) {
      mismatches.push(`${feature}: \`${exportName}\` is not appended to stainlexKeySets.`);
    }
    keySets.set(feature, [...(keySets.get(feature) ?? []), ...patterns]);
  }

  return keySets;
}

const wikiKeys = new Map(
  (await readFeatureOwnershipRows(join(projectRoot, 'wiki', '02-spec')))
    .filter((row) => row.stainlexKeyPatterns.length > 0)
    .map((row) => [row.feature, row.stainlexKeyPatterns]),
);
const codeKeys = await readCodeKeySets();

for (const feature of [...new Set([...wikiKeys.keys(), ...codeKeys.keys()])].sort()) {
  const wikiPatterns = wikiKeys.get(feature) ?? [];
  const codePatterns = codeKeys.get(feature) ?? [];

  for (const pattern of wikiPatterns.filter((key) => !codePatterns.includes(key))) {
    mismatches.push(`${feature}: \`${pattern}\` is in stainlex_keys but in no key set.`);
  }
  for (const pattern of codePatterns.filter((key) => !wikiPatterns.includes(key))) {
    mismatches.push(`${feature}: \`${pattern}\` is in a key set but not in stainlex_keys.`);
  }
}

if (mismatches.length > 0) {
  console.log(mismatches.join('\n'));
  process.exit(1);
}

console.log("Every key set matches its feature page's stainlex_keys.");
