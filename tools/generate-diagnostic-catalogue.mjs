#!/usr/bin/env node
// Generates the diagnostic catalogue constants in `packages/diagnostics/src/constants/` from two wiki
// tables: the Stainless catalogue's "Every documented code" and F4's "Stainlex-only codes".
//
// The wiki is the single source of which codes exist, at which severities, and who owns them. Copying
// the tables into code by hand would let the two drift, and a drifted catalogue either rejects a code
// the wiki promises (P6) or lets a stage invent one. So the constants are generated, and `--check`
// (run by `pnpm harness`) fails when a committed file no longer matches the wiki. A later task that
// adds a code adds a row to F4's table and re-runs this script.
//
// Each code also carries its meaning (M11 task 844): the Stainless page's "Meaning (paraphrased)" cell, or F4's
// "Raised when" cell, with its Markdown kept. A blank meaning fails the generator, as a wrapped row does. The one
// hosted identifier a meaning names, F4's `stainless_api_key` action input, is redacted (phase 3 plan §10 row 26),
// because the generated constants are product source and the hosted-name guard bans it there.
//
// Usage: node tools/generate-diagnostic-catalogue.mjs [--check] [--root <dir>]   (default root: the repository)
// Writes the two constants, or with --check exits 1 when either is stale.

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { resolveProjectRoot } from './lib/source-walk.mjs';

const projectRoot = resolveProjectRoot();
const isCheck = process.argv.includes('--check');
const stainlessPagePath = 'wiki/03-stainless-reference/diagnostics-catalogue.md';
const stainlexPagePath = 'wiki/02-spec/f04-diagnostics.md';
const specDirectory = 'wiki/02-spec';
const constantsDirectory = 'packages/diagnostics/src/constants';
const amendmentsPath = `${constantsDirectory}/diagnostic-severity-amendments.constant.ts`;

/** Severity names in ascending order, as the `DiagnosticSeverity` enum declares them. */
const severityOrder = ['note', 'warning', 'error', 'fatal'];
/** The single letters the Stainless catalogue uses for a severity. */
const severityOfLetter = { F: 'fatal', E: 'error', W: 'warning', N: 'note' };
/** The owner of a code whose wiki row names no feature. */
const defaultOwner = 'F4';
/**
 * Misc codes the F1 page says ingestion raises. The category table names an owner only for the Misc
 * command errors, so these two are placed by F1 and every other Misc code falls to `defaultOwner`.
 */
const ingestionMiscCodes = new Set(['OpenAPISpecFatalError', 'NoHTTPMethodFound']);
const commandErrorPattern = /CommandError$/;
/** The hosted-Stainless identifier a meaning may name, with any backticks around it, matched in any case. */
const hostedApiKeyPattern = /`?stainless_api_key`?/gi;
/** What a meaning says in place of the hosted identifier. */
const hostedApiKeyWording = 'the hosted API key';
const featureIdPattern = /F\d+/g;

/**
 * Reads the code rows of the table under a heading.
 *
 * @param {string} source the page's text
 * @param {string} heading the section's heading line
 * @returns {string[][]} each row as its trimmed cells; header and separator rows are left out
 */
function readTableRows(source, heading) {
  const start = source.indexOf(heading);

  if (start === -1) {
    throw new Error(`Heading "${heading}" not found.`);
  }

  const lines = source
    .slice(start + heading.length)
    .split(/^(?:#|\*\*)/m)[0]
    .split('\n');
  // A row wrapped onto a second line would otherwise be dropped without a word (P1): every line
  // after the table's first row must be a row of its own, or end the table with a blank line.
  const firstRow = lines.findIndex((line) => line.startsWith('| `'));
  const tableEnd = lines.findIndex((line, index) => index > firstRow && line.trim() === '');
  const tableLines =
    firstRow === -1 ? [] : lines.slice(firstRow, tableEnd === -1 ? undefined : tableEnd);
  const strayLine = tableLines.find((line) => !line.startsWith('| `'));
  if (strayLine !== undefined) {
    throw new Error(
      `A row of the table under "${heading}" is wrapped or malformed: "${strayLine}".`,
    );
  }
  // A row after a blank line inside the section would be dropped the same way.
  const rowAfterTable =
    tableEnd === -1 ? undefined : lines.slice(tableEnd).find((line) => line.startsWith('| `'));
  if (rowAfterTable !== undefined) {
    throw new Error(
      `A row under "${heading}" follows a blank line that ends its table: "${rowAfterTable}".`,
    );
  }
  return tableLines.map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );
}

/**
 * Reads a code out of a table cell such as `` `Endpoint/NotFound` ``.
 *
 * @param {string} cell the cell's text
 * @returns {string} the code without its backticks
 */
function readCode(cell) {
  return /`([^`]+)`/.exec(cell)[1];
}

/**
 * Reads a code's meaning out of its table cell, with the hosted API key's name redacted.
 *
 * @param {string} code the code the row is for, named in the error a blank cell raises
 * @param {string} cell the meaning cell's text, Markdown kept
 * @returns {string} the meaning
 */
function readMeaning(code, cell) {
  if (cell === undefined || cell.trim() === '') {
    throw new Error(
      `${code} has an empty meaning; every catalogue row must say what the code means.`,
    );
  }
  return cell.replace(hostedApiKeyPattern, hostedApiKeyWording);
}

/**
 * Renders a meaning as a single-quoted TypeScript string.
 *
 * @param {string} meaning the meaning
 * @returns {string} the string literal
 */
function renderMeaning(meaning) {
  return `'${meaning.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

/**
 * Lists the severities named in a cell.
 *
 * @param {string} cell a single-letter mark (`E`) or prose naming Fatal, Error, Warning or Note
 * @returns {string[]} the severities, least severe first, without repeats
 */
function readSeverities(cell) {
  const named =
    severityOfLetter[cell] === undefined
      ? [...cell.matchAll(/\b(Fatal|Error|Warning|Note)\b/g)].map((match) => match[1].toLowerCase())
      : [severityOfLetter[cell]];

  return severityOrder.filter((severity) => named.includes(severity));
}

/**
 * Reads the amendments file's rows. The file is TypeScript, so its one-line rows are read by pattern.
 *
 * @param {string} source the amendments file's text
 * @returns {{ code: string, addedSeverity: string }[]} the amendments
 */
function readAmendments(source) {
  return [
    ...source.matchAll(
      /\{ code: '([^']+)', addedSeverity: DiagnosticSeverity\.(\w+), source: '[^']+' \}/g,
    ),
  ].map((match) => ({ code: match[1], addedSeverity: match[2] }));
}

/**
 * Reads the category table: each category prefix's owning feature, and the owner of the Misc
 * command errors.
 *
 * @param {string} source the Stainless catalogue page's text
 * @param {string[]} specPages the file names under `wiki/02-spec`
 * @returns {{ ownerOfPrefix: Map<string, string>, commandErrorOwner: string }} the owners
 */
function readCategoryOwners(source, specPages) {
  const ownerOfPrefix = new Map();
  let commandErrorOwner = defaultOwner;

  for (const cells of readTableRows(source, '## Owning feature by category')) {
    const prefixes = [...cells[0].matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    const owners = cells[1].match(featureIdPattern);

    if (cells[0].includes('Misc command errors')) {
      commandErrorOwner = owners[1];
    }

    for (const prefix of prefixes) {
      // A language or target row lists one range ("F21–F28"), so that feature is found by its page
      // name (`f22-python.md`); any other row's first owner owns the whole category.
      const page = specPages.find((name) =>
        new RegExp(`^f(\\d+)-${prefix.toLowerCase()}(-|\\.)`).test(name),
      );

      ownerOfPrefix.set(
        prefix,
        page === undefined ? owners[0] : `F${Number(/^f(\d+)/.exec(page)[1])}`,
      );
    }
  }

  return { ownerOfPrefix, commandErrorOwner };
}

/**
 * Renders one catalogue row on one line.
 *
 * @param {{ code: string, severities: string[], owner: string, meaning: string }} row the row
 * @returns {string} the TypeScript object literal
 */
function renderRow(row) {
  const severities = row.severities.map((severity) => `DiagnosticSeverity.${severity}`).join(', ');

  return `  { code: '${row.code}', allowedSeverities: [${severities}], owner: '${row.owner}', meaning: ${renderMeaning(row.meaning)} },`;
}

/**
 * Renders one generated constant file. `prettier-ignore` keeps the formatter from re-wrapping the
 * one-row-per-line table, so `--check` compares like with like.
 *
 * @param {{ constantName: string, summary: string, remarks: string, rows: object[] }} file the content
 * @returns {string} the file's text, LF-terminated
 */
function renderFile(file) {
  return [
    '// Generated by tools/generate-diagnostic-catalogue.mjs from the wiki. Do not edit: change the',
    '// wiki, then run `node tools/generate-diagnostic-catalogue.mjs`. `pnpm harness` fails when this',
    '// file is stale.',
    '',
    "import { DiagnosticSeverity } from '../enums/diagnostic-severity.enum.js';",
    "import type { IDiagnosticDefinition } from '../interfaces/i-diagnostic-definition.js';",
    '',
    '/**',
    ` * ${file.summary}`,
    ' *',
    ' * @remarks',
    ` * ${file.remarks}`,
    ' */',
    '// prettier-ignore',
    `export const ${file.constantName}: readonly IDiagnosticDefinition[] = [`,
    ...file.rows.map(renderRow),
    '];',
    '',
  ].join('\n');
}

/**
 * Picks the owner of a Stainless code: its category's owner, or for a Misc code (no category
 * prefix) the command-error owner, F1 for ingestion codes, else the default.
 *
 * @param {string} code the Stainless code
 * @param {{ ownerOfPrefix: Map<string, string>, commandErrorOwner: string }} owners the category owners
 * @returns {string} the feature id
 */
function resolveStainlessOwner(code, owners) {
  if (code.includes('/')) {
    const owner = owners.ownerOfPrefix.get(code.split('/')[0]);

    if (owner === undefined) {
      throw new Error(`${code}: no owner for its category in the category table.`);
    }

    return owner;
  }

  if (ingestionMiscCodes.has(code)) {
    return 'F1';
  }

  return commandErrorPattern.test(code) ? owners.commandErrorOwner : defaultOwner;
}

const readText = (path) => readFile(join(projectRoot, ...path.split('/')), 'utf8');
const stainlessPage = await readText(stainlessPagePath);
const specPages = await readdir(join(projectRoot, ...specDirectory.split('/'))).catch(() => []);
const amendments = readAmendments(await readText(amendmentsPath).catch(() => ''));
const owners = readCategoryOwners(stainlessPage, specPages);

const stainlessRows = readTableRows(stainlessPage, '## Every documented code').map((cells) => {
  const code = readCode(cells[0]);
  const added = amendments
    .filter((amendment) => amendment.code === code)
    .map((amendment) => amendment.addedSeverity);
  const allowed = [...readSeverities(cells[1]), ...added];

  return {
    code,
    severities: severityOrder.filter((severity) => allowed.includes(severity)),
    owner: resolveStainlessOwner(code, owners),
    meaning: readMeaning(code, cells[2]),
  };
});

for (const amendment of amendments) {
  if (!stainlessRows.some((row) => row.code === amendment.code)) {
    throw new Error(`Amendment names ${amendment.code}, which is not in the Stainless catalogue.`);
  }
}

const stainlexRows = readTableRows(await readText(stainlexPagePath), '### Stainlex-only codes').map(
  (cells) => ({
    code: readCode(cells[0]),
    severities: readSeverities(cells[1]),
    owner: cells[3].match(featureIdPattern)?.[0] ?? defaultOwner,
    meaning: readMeaning(readCode(cells[0]), cells[2]),
  }),
);

const outputs = [
  {
    path: `${constantsDirectory}/stainless-diagnostics.constant.ts`,
    text: renderFile({
      constantName: 'stainlessDiagnostics',
      summary: 'Every diagnostic code Stainless documents, in the order of its catalogue.',
      remarks:
        "Severities, owners and meanings come from the wiki's Stainless diagnostics catalogue, plus the amendments in `diagnostic-severity-amendments.constant.ts`.",
      rows: stainlessRows,
    }),
  },
  {
    path: `${constantsDirectory}/stainlex-diagnostics.constant.ts`,
    text: renderFile({
      constantName: 'stainlexDiagnostics',
      summary: 'Every diagnostic code only stainlex raises, in the order of the F4 table.',
      remarks:
        "Severities, owners and meanings come from the 'Stainlex-only codes' table of the F4 page; the hosted API key's name is redacted from a meaning.",
      rows: stainlexRows,
    }),
  },
];

let isStale = false;

for (const output of outputs) {
  const absolutePath = join(projectRoot, ...output.path.split('/'));

  if (!isCheck) {
    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, output.text);
    console.log(`Wrote ${output.path}.`);
  } else if ((await readFile(absolutePath, 'utf8').catch(() => null)) !== output.text) {
    console.log(
      `${output.path}: stale against the wiki. Run node tools/generate-diagnostic-catalogue.mjs.`,
    );
    isStale = true;
  }
}

if (isStale) {
  process.exit(1);
} else if (isCheck) {
  console.log('The diagnostic catalogue constants match the wiki.');
}
