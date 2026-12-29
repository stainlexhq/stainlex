// Checks the packed `@stainlex/cli` tarball before anything ships it (release 0.1, R1, task 1107): its
// size, the files it may not carry, the font licences it must carry, secret-shaped strings and hosted-Stainless
// names.
//
// The tarball is read in memory, never extracted, so a check can never write outside a scratch
// directory or follow a link. A file with a NUL byte is binary (WebAssembly) and is not read as text,
// as `tools/check-no-hosted-stainless.mjs` does.
//
// The hosted-name rule is decision D-10. Every file but the bundle is scanned as that guard's
// `--sdk-output` mode scans generated output: any hosted identifier is a problem. The bundle inlines
// `hosted-stainless-identifiers.constant.ts`, which adopt, migrate and the action need to DETECT the
// names, so in `dist/stainlex.mjs` and its chunks together each identifier is allowed exactly as often as that
// constant's code (its comments stripped by esbuild, as the bundle strips them) spells it, and no more.
//
// `tools/pack-cli.mjs` runs `checkTarball` on every tarball it packs.

import { readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { transformSync } from 'esbuild';

import { hostedStainlessIdentifiers } from '../../../packages/repo/src/constants/hosted-stainless-identifiers.constant.ts';
import {
  actionWorkspacePaths,
  monitorFontLicenceFiles,
  monitorFontsWorkspacePath,
  shippedTreeDirectory,
} from '../../../tools/lib/ship-assets.mjs';

/**
 * The tarball's size budget (decision D-17): the tarball measured 10,371,073 bytes on 2026-12-13
 * (task 1107, version 0.0.0); x 1.25 is 12,963,841, rounded up to the next MiB.
 */
export const cliTarballBudgetBytes = 13 * 1024 * 1024;

/** Every path in an npm tarball sits under this directory. */
const tarballRoot = 'package/';

/** The bundle, `stainlex.mjs` and its chunks: together they may carry the detection constant's identifiers once (D-10). */
const bundlePathPattern = /^package\/dist\/[^/]+\.mjs$/;

/** The fixture directories the CLI ships on purpose: those among the workspace paths it reads. */
const shippedFixtureDirectories = actionWorkspacePaths
  .filter((path) => path.split('/').includes('fixtures'))
  .map((path) => `${tarballRoot}dist/${shippedTreeDirectory}/${path}/`);

/**
 * Secret shapes, each matched on its real token format so a name such as `npm_config_cache`, or a
 * template such as `_authToken=${NODE_AUTH_TOKEN}`, in bundled code is not one:
 * - npm: an `npm_` token, and an `.npmrc` `_authToken=` line holding a literal token (an `npm_`
 *   token or a legacy UUID token);
 * - GitHub: the `ghp_`, `gho_`, `ghu_`, `ghs_` (the Actions `GITHUB_TOKEN`) and `ghr_` tokens, and
 *   fine-grained `github_pat_` tokens;
 * - AWS: long-term `AKIA` and temporary STS `ASIA` access key ids;
 * - Slack: `xoxa`, `xoxb`, `xoxe`, `xoxo`, `xoxp`, `xoxr` and `xoxs` tokens, `xapp` app tokens and
 *   incoming-webhook URLs;
 * - a PEM private key: its `BEGIN … PRIVATE KEY` line followed by base64 key material, with real
 *   line breaks or escaped `\n` / `\r` ones, as a key pasted into a JSON or JS string holds them.
 */
const secretPatterns = [
  { name: 'npm token', pattern: /\bnpm_[A-Za-z0-9]{36}\b/ },
  {
    name: 'npm auth token line',
    pattern:
      /_authToken\s*=\s*["']?(?:npm_[A-Za-z0-9]{36}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/,
  },
  { name: 'GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36}\b/ },
  { name: 'GitHub fine-grained token', pattern: /\bgithub_pat_[A-Za-z0-9_]{82}\b/ },
  { name: 'AWS access key id', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'Slack token', pattern: /\bxox[abeoprs]-[0-9A-Za-z-]{10,}/ },
  { name: 'Slack app token', pattern: /\bxapp-\d-[A-Za-z0-9-]{10,}/ },
  { name: 'Slack webhook URL', pattern: /hooks\.slack\.com\/services\/[A-Za-z0-9]/ },
  {
    name: 'PEM private key',
    pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----(?:\s|\\[nr])*[A-Za-z0-9+/=]{40,}/,
  },
];

/** A tar archive's block size: every header is one block, and every file's content fills whole blocks. */
const tarBlockBytes = 512;

/**
 * Reads a tar header field as text up to its first NUL.
 *
 * @param {Buffer} header a 512-byte header block
 * @param {number} offset the field's offset
 * @param {number} length the field's length
 * @returns {string} the field's text
 */
function readField(header, offset, length) {
  const field = header.subarray(offset, offset + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? length : end).toString('utf8');
}

/**
 * Reads the `path` record of a pax extended header, which overrides the next entry's name.
 *
 * @param {Buffer} content the pax header's content: `<length> <key>=<value>\n` records
 * @returns {string | undefined} the path, or `undefined` when the header sets none
 */
function readPaxPath(content) {
  const record = content
    .toString('utf8')
    .split('\n')
    .find((line) => / path=/.test(line));
  return record?.slice(record.indexOf('=') + 1);
}

/**
 * Reads every regular file of a gzipped tar, as `npm pack` writes it.
 *
 * @param {string} tarballPath the `.tgz`
 * @returns {readonly import('./tarball-checks.mjs').ITarballEntry[]} each file's path and bytes, in
 *   archive order
 */
export function readTarball(tarballPath) {
  const archive = gunzipSync(readFileSync(tarballPath));
  const entries = [];
  let paxPath;
  for (let offset = 0; offset + tarBlockBytes <= archive.length;) {
    const header = archive.subarray(offset, offset + tarBlockBytes);
    const name = readField(header, 0, 100);
    if (name === '') {
      break;
    }
    const size = Number.parseInt(readField(header, 124, 12).trim() || '0', 8);
    const type = readField(header, 156, 1);
    const content = archive.subarray(offset + tarBlockBytes, offset + tarBlockBytes + size);
    const prefix = readField(header, 345, 155);
    if (type === 'x') {
      paxPath = readPaxPath(content);
    } else if (type === '0' || type === '') {
      entries.push({ path: paxPath ?? (prefix === '' ? name : `${prefix}/${name}`), content });
      paxPath = undefined;
    }
    offset += tarBlockBytes + Math.ceil(size / tarBlockBytes) * tarBlockBytes;
  }
  return entries;
}

/**
 * Names why a tarball path may not ship, if it may not.
 *
 * @param {string} path a tarball path, under `package/`
 * @returns {string | undefined} the reason, or `undefined` when the path may ship
 */
function describeStrayFile(path) {
  const segments = path.split('/');
  const fileName = posix.basename(path);
  if (path.startsWith(`${tarballRoot}src/`)) {
    return 'source directory';
  }
  if (fileName.includes('.spec.')) {
    return 'spec file';
  }
  if (fileName.startsWith('.env')) {
    return 'environment file';
  }
  if (segments.includes('.cache') || segments.includes('.fixtures')) {
    return 'cache or fixture build';
  }
  const isFixture = segments.includes('fixtures');
  if (isFixture && !shippedFixtureDirectories.some((directory) => path.startsWith(directory))) {
    return 'test fixture outside the shipped set';
  }
  return undefined;
}

/**
 * Finds the files a tarball may not carry: `src/`, specs, `.env*`, `.cache`, `.fixtures`, and any
 * fixture outside the shipped conformance fixtures.
 *
 * @param {readonly import('./tarball-checks.mjs').ITarballEntry[]} entries the tarball's files
 * @returns {readonly string[]} one `<path>: <reason>` problem per stray file
 */
export function findStrayFiles(entries) {
  return entries.flatMap(({ path }) => {
    const reason = describeStrayFile(path);
    return reason === undefined ? [] : [`${path}: ${reason}`];
  });
}

/**
 * Reads a text file's content, or nothing for a binary one.
 *
 * @param {import('./tarball-checks.mjs').ITarballEntry} entry a tarball file
 * @returns {string | undefined} its UTF-8 text, or `undefined` when it holds a NUL byte
 */
function readText(entry) {
  return entry.content.includes(0) ? undefined : entry.content.toString('utf8');
}

/**
 * Finds secret-shaped strings in the tarball's text files.
 *
 * @param {readonly import('./tarball-checks.mjs').ITarballEntry[]} entries the tarball's files
 * @returns {readonly string[]} one `<path>: <secret kind>` problem per kind found in a file
 */
export function findSecrets(entries) {
  return entries.flatMap((entry) => {
    const text = readText(entry) ?? '';
    return secretPatterns
      .filter(({ pattern }) => pattern.test(text))
      .map(({ name }) => `${entry.path}: ${name}`);
  });
}

/**
 * Counts the case-insensitive occurrences of a lower-cased identifier in a text.
 *
 * @param {string} text the text
 * @param {string} identifier a lower-cased identifier
 * @returns {number} how many times it appears
 */
function countOccurrences(text, identifier) {
  return text.toLowerCase().split(identifier).length - 1;
}

/**
 * How often the detection constant's code, with its comments stripped as the bundle strips them,
 * spells each identifier: the bundle's allowance (D-10).
 *
 * @returns {ReadonlyMap<string, number>} identifier to allowed count
 */
function readBundleAllowance() {
  const constantPath = new URL(
    '../../../packages/repo/src/constants/hosted-stainless-identifiers.constant.ts',
    import.meta.url,
  );
  const { code } = transformSync(readFileSync(constantPath, 'utf8'), { loader: 'ts' });
  return new Map(
    hostedStainlessIdentifiers.map((identifier) => [
      identifier,
      countOccurrences(code, identifier),
    ]),
  );
}

/**
 * Finds hosted-Stainless names (D-10): any in a file but the bundle's, and any in the bundle's files beyond what
 * the detection constant contributes to all of them together.
 *
 * @param {readonly import('./tarball-checks.mjs').ITarballEntry[]} entries the tarball's files
 * @returns {readonly string[]} one problem per identifier found where it may not be
 */
export function findHostedNames(entries) {
  const allowance = new Map(readBundleAllowance());
  return entries.flatMap((entry) => {
    const text = readText(entry) ?? '';
    return hostedStainlessIdentifiers.flatMap((identifier) => {
      const count = countOccurrences(text, identifier);
      const allowed = bundlePathPattern.test(entry.path) ? (allowance.get(identifier) ?? 0) : 0;
      if (allowed > 0) {
        allowance.set(identifier, Math.max(0, allowed - count));
      }
      return count > allowed
        ? [`${entry.path}: contains '${identifier}' ${count} time(s), ${allowed} allowed`]
        : [];
    });
  });
}

/**
 * Finds the font licence files the tarball lacks: the bundle embeds the monitor's fonts, so each OFL text and the
 * NOTICE must travel with it (SIL OFL 1.1 §2, F48 task 1218).
 *
 * @param {readonly import('./tarball-checks.mjs').ITarballEntry[]} entries the tarball's files
 * @returns {readonly string[]} one `<path>: missing font licence` problem per absent file
 */
export function findMissingFontLicences(entries) {
  const paths = new Set(entries.map((entry) => entry.path));
  return monitorFontLicenceFiles
    .map(
      (file) => `${tarballRoot}dist/${shippedTreeDirectory}/${monitorFontsWorkspacePath}/${file}`,
    )
    .filter((path) => !paths.has(path))
    .map((path) => `${path}: missing font licence`);
}

/**
 * Runs every check on a packed tarball.
 *
 * @param {string} tarballPath the `.tgz` `npm pack` wrote
 * @returns {readonly string[]} the problems, empty when the tarball may ship
 */
export function checkTarball(tarballPath) {
  const sizeBytes = statSync(tarballPath).size;
  const entries = readTarball(tarballPath);
  const sizeProblems =
    sizeBytes > cliTarballBudgetBytes
      ? [`${tarballPath}: ${sizeBytes} bytes, over the ${cliTarballBudgetBytes}-byte budget`]
      : [];
  return [
    ...sizeProblems,
    ...findStrayFiles(entries),
    ...findMissingFontLicences(entries),
    ...findSecrets(entries),
    ...findHostedNames(entries),
  ];
}
