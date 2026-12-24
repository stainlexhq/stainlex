#!/usr/bin/env node
// `node tools/measure-fidelity.mjs`: how close a generated SDK is to the Stainless SDK it reproduces
// (M18 design 3 §12, decision H-24 (a)). It measures and publishes file and line identity per file class:
//   - generatedApi: the files the API's shape decides (`resources/`, `types/`, `api.md`, Go resource files);
//   - runtime: the client, transport and helper files, written fresh by rule, so measured and not targeted;
//   - scaffolding: manifests, scripts, CI, tests and docs.
// There is no threshold: a threshold is a later decision, once numbers exist.
//
// Two directories are compared, the generated SDK and the pinned reference SDK (the `tests.cacheDirectory`
// of a `test/reference/*/reference.json` pin, seeded by `pnpm reference:fetch`). Identical files are paired
// by path and compared as text with line endings normalised. Identical lines are counted per paired file
// as a multiset intersection, so a moved line still counts: the number is a lower bound on identity, not a
// diff size. The script reads files only; it never uses the network and builds nothing.
//
// Usage: node tools/measure-fidelity.mjs --target <python|go> --generated <dir> --reference <dir> [--json]

import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

/** The Go paths that are runtime: the helper packages and the field and alias plumbing. */
const goRuntimePattern = /^(?:internal|option|packages|shared)\/|^(?:field|aliases)\.go$/;

/** The files that are never read: version control, vendored and dependency trees. */
const skippedDirectories = new Set(['.git', 'node_modules', '.venv', '__pycache__', 'vendor']);

/** The classes, in the order they are reported. */
export const fidelityFileClasses = ['generatedApi', 'runtime', 'scaffolding'];

/**
 * Says which class a Python SDK file belongs to.
 *
 * @param {string} path - the file's POSIX path relative to the SDK root.
 * @returns {import('./interfaces/fidelity.interface.ts').FidelityFileClass} the class.
 */
function classifyPythonFile(path) {
  if (path === 'api.md') {
    return 'generatedApi';
  }
  const inPackage = /^src\/[^/]+\/(.+)$/.exec(path);
  if (inPackage === null) {
    return 'scaffolding';
  }
  return /^(?:resources|types)\//.test(inPackage[1]) ? 'generatedApi' : 'runtime';
}

/**
 * Says which class a Go SDK file belongs to.
 *
 * @param {string} path - the file's POSIX path relative to the SDK root.
 * @returns {import('./interfaces/fidelity.interface.ts').FidelityFileClass} the class.
 */
function classifyGoFile(path) {
  if (!path.endsWith('.go') && path !== 'api.md') {
    return 'scaffolding';
  }
  if (path.endsWith('_test.go')) {
    return 'scaffolding';
  }
  return goRuntimePattern.test(path) ? 'runtime' : 'generatedApi';
}

/**
 * Classifies one file of a target's SDK.
 *
 * @param {import('./interfaces/fidelity.interface.ts').FidelityTarget} target - the SDK language.
 * @param {string} path - the file's POSIX path relative to the SDK root.
 * @returns {import('./interfaces/fidelity.interface.ts').FidelityFileClass} the class.
 */
export function classifyFile(target, path) {
  return target === 'python' ? classifyPythonFile(path) : classifyGoFile(path);
}

/**
 * Reads every file under a directory as LF-normalised text, keyed by POSIX relative path.
 *
 * @param {string} root - the SDK's root directory.
 * @returns {Map<string, string>} the files.
 */
export function readSdkFiles(root) {
  const files = new Map();
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!skippedDirectories.has(entry.name)) {
          walk(absolute);
        }
      } else if (entry.isFile()) {
        const path = relative(root, absolute).split(sep).join(posix.sep);
        files.set(path, readFileSync(absolute, 'utf8').replace(/\r\n/g, '\n'));
      }
    }
  };
  walk(root);
  return files;
}

/**
 * Splits text into its lines; an empty text has none.
 *
 * @param {string} text - the file's text.
 * @returns {string[]} the lines.
 */
function toLines(text) {
  if (text === '') {
    return [];
  }
  const lines = text.split('\n');
  return text.endsWith('\n') ? lines.slice(0, -1) : lines;
}

/**
 * Counts the lines two files share, as the size of the multiset intersection of their lines.
 *
 * @param {string[]} generatedLines - the generated file's lines.
 * @param {string[]} referenceLines - the reference file's lines.
 * @returns {number} the shared line count.
 */
function countSharedLines(generatedLines, referenceLines) {
  const available = new Map();
  for (const line of referenceLines) {
    available.set(line, (available.get(line) ?? 0) + 1);
  }
  let shared = 0;
  for (const line of generatedLines) {
    const left = available.get(line) ?? 0;
    if (left > 0) {
      available.set(line, left - 1);
      shared += 1;
    }
  }
  return shared;
}

/**
 * Builds an empty count set.
 *
 * @returns {import('./interfaces/fidelity.interface.ts').IFidelityClassCounts} zeroes.
 */
function emptyCounts() {
  return {
    referenceFiles: 0,
    generatedFiles: 0,
    pairedFiles: 0,
    identicalFiles: 0,
    referenceLines: 0,
    generatedLines: 0,
    identicalLines: 0,
  };
}

/**
 * Measures a generated SDK against its reference SDK.
 *
 * @param {import('./interfaces/fidelity.interface.ts').FidelityTarget} target - the SDK language.
 * @param {Map<string, string>} generated - the generated SDK's files (`readSdkFiles`).
 * @param {Map<string, string>} reference - the reference SDK's files.
 * @returns {import('./interfaces/fidelity.interface.ts').IFidelityReport} the counts per class.
 */
export function measureFidelity(target, generated, reference) {
  const report = Object.fromEntries(fidelityFileClasses.map((name) => [name, emptyCounts()]));
  for (const [path, text] of reference) {
    const counts = report[classifyFile(target, path)];
    const lines = toLines(text);
    counts.referenceFiles += 1;
    counts.referenceLines += lines.length;
    const generatedText = generated.get(path);
    if (generatedText !== undefined) {
      const generatedLines = toLines(generatedText);
      counts.pairedFiles += 1;
      counts.identicalFiles += generatedText === text ? 1 : 0;
      counts.identicalLines += countSharedLines(generatedLines, lines);
    }
  }
  for (const [path, text] of generated) {
    const counts = report[classifyFile(target, path)];
    counts.generatedFiles += 1;
    counts.generatedLines += toLines(text).length;
  }
  return report;
}

/**
 * Formats a share as a percentage with one decimal.
 *
 * @param {number} part - the numerator.
 * @param {number} whole - the denominator.
 * @returns {string} the percentage, `n/a` for an empty whole.
 */
function toPercent(part, whole) {
  return whole === 0 ? 'n/a' : `${((part / whole) * 100).toFixed(1)}%`;
}

/**
 * Renders a report as a Markdown table: identity over the reference's files and lines.
 *
 * @param {import('./interfaces/fidelity.interface.ts').IFidelityReport} report - the measurement.
 * @returns {string} the table.
 */
export function formatFidelityTable(report) {
  const rows = fidelityFileClasses.map((name) => {
    const c = report[name];
    return `| ${name} | ${c.identicalFiles} / ${c.referenceFiles} (${toPercent(c.identicalFiles, c.referenceFiles)}) | ${c.identicalLines} / ${c.referenceLines} (${toPercent(c.identicalLines, c.referenceLines)}) | ${c.generatedFiles} | ${c.generatedLines} |`;
  });
  return [
    '| File class | Identical files / reference files | Identical lines / reference lines | Generated files | Generated lines |',
    '|---|---|---|---|---|',
    ...rows,
  ].join('\n');
}

/**
 * Reads the value after a flag.
 *
 * @param {string} flag - the flag, e.g. `--target`.
 * @returns {string | undefined} its value.
 */
function readFlag(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = readFlag('--target');
  const generatedRoot = readFlag('--generated');
  const referenceRoot = readFlag('--reference');
  if (
    (target !== 'python' && target !== 'go') ||
    generatedRoot === undefined ||
    referenceRoot === undefined
  ) {
    console.error(
      'Usage: node tools/measure-fidelity.mjs --target <python|go> --generated <dir> --reference <dir> [--json]',
    );
    process.exit(2);
  }
  const report = measureFidelity(target, readSdkFiles(generatedRoot), readSdkFiles(referenceRoot));
  console.log(
    process.argv.includes('--json') ? JSON.stringify(report, null, 2) : formatFidelityTable(report),
  );
}
