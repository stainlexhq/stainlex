#!/usr/bin/env node
// Checks the API reference of a built docs site, after `astro build`. `stainlex build` runs it; to run it by hand:
//
//   node src/stainlex/verify.mjs dist
//
// It checks that every page of `sdk.json` and both of its Markdown twins are in the built site, and that every curl
// and PowerShell sample parses. No sample is run. Without a folder, only the samples are checked.
//
// It prints one JSON object per problem, one per line, and exits 1 when a page is missing or a sample does not parse.
// Options: --bash=<path> and --pwsh=<path> name the bash and the PowerShell 7 that parse the samples; the default is
// the one on PATH, and an empty --bash= says that there is none. --built-after=<milliseconds since 1970> takes a site
// that is older for one that is not there.

import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative, sep } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';

import { buildReferenceRoutes } from './lib/routes.ts';

/** The file the integration writes at the base path of every reference, whatever the options are. */
const referenceMarker = 'llms.txt';

/**
 * Parses every text of a JSON array on standard input, and prints one JSON object per text that does not parse. The
 * parser only reads the text: nothing in it is run.
 */
const powerShellParser = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$parsed = ConvertFrom-Json ([Console]::In.ReadToEnd())
$texts = @($parsed)
for ($index = 0; $index -lt $texts.Count; $index++) {
  $tokens = $null
  $errors = $null
  [void][System.Management.Automation.Language.Parser]::ParseInput($texts[$index], [ref]$tokens, [ref]$errors)
  if ($errors.Count -gt 0) {
    ConvertTo-Json -Compress @{ index = $index; message = $errors[0].Message }
  }
}`;

const sdk = JSON.parse(readFileSync(new URL('./sdk.json', import.meta.url), 'utf8'));
const options = process.argv.slice(2);
const siteDirectory = options.find((option) => !option.startsWith('--'));
const bash = readOption('bash', 'bash');
const pwsh = readOption('pwsh', 'pwsh');
const builtAfter = Number(readOption('built-after', '0'));

const problems = [
  ...(siteDirectory === undefined ? [] : checkPages(siteDirectory)),
  ...(await checkCurlSamples()),
  ...(await checkPowerShellSamples()),
];
for (const problem of problems) {
  process.stdout.write(`${JSON.stringify(problem)}\n`);
}
if (problems.some(({ kind }) => kind !== 'siteMissing' && kind !== 'toolMissing')) {
  process.exitCode = 1;
}

/** Reads the value of an option. */
function readOption(name, defaultValue) {
  const prefix = `--${name}=`;
  return options.find((option) => option.startsWith(prefix))?.slice(prefix.length) ?? defaultValue;
}

/** Finds the pages and twins that are not in the built site. */
function checkPages(directory) {
  if (!existsSync(directory)) {
    return [{ kind: 'siteMissing', directory }];
  }
  const files = listFiles(directory);
  if (isFromEarlierBuild(directory, files)) {
    return [{ kind: 'siteMissing', directory }];
  }
  const routes = buildReferenceRoutes(sdk, '/reference');
  const countPages = (basePath) =>
    routes.filter((route) => hasOneOf(files, listPageFiles(basePath, route))).length;
  // The base path is an option of the user's config, so it is read from the site: where most pages are.
  const [found] = [...files]
    .filter((file) => file.endsWith(`/${referenceMarker}`))
    .map((file) => file.slice(0, -referenceMarker.length - 1))
    .map((basePath) => ({ basePath, pageCount: countPages(basePath) }))
    .sort((left, right) => right.pageCount - left.pageCount);
  if (found === undefined || found.pageCount === 0) {
    return [{ kind: 'integrationMissing', directory }];
  }
  return routes.flatMap((route) => {
    const path = joinPath(found.basePath, route);
    const isPageMissing = !hasOneOf(files, listPageFiles(found.basePath, route));
    const missing = [
      ...(isPageMissing ? [`${path}/index.html`] : []),
      ...[`${path}.md`, `${path}/index.md`].filter((file) => !files.has(file)),
    ];
    return missing.map((file) => ({ kind: 'routeMissing', file, page: describePage(route) }));
  });
}

/** Lists a folder's files as POSIX paths. A macOS disk can spell an accented name in its decomposed form. */
function listFiles(directory) {
  return new Set(
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(directory, `${entry.parentPath}${sep}${entry.name}`))
      .map((path) => path.split(sep).join('/').normalize('NFC')),
  );
}

/** Tells whether a build left every page as it was: then it wrote the site to another folder. */
function isFromEarlierBuild(directory, files) {
  const pages = [...files].filter((file) => file.endsWith('.html') || file.endsWith('.txt'));
  return (
    pages.length > 0 && pages.every((file) => statSync(join(directory, file)).mtimeMs < builtAfter)
  );
}

function hasOneOf(files, candidates) {
  return candidates.some((candidate) => files.has(candidate));
}

/** Lists where Astro writes a page: the first is its default, the second `build.format: 'file'`. */
function listPageFiles(basePath, route) {
  const path = joinPath(basePath, route);
  return [`${path}/index.html`, `${path}.html`];
}

function joinPath(basePath, { slug }) {
  return (slug === undefined ? basePath : `${basePath}/${slug}`).normalize('NFC');
}

/** Names a page as the user knows it: the language, then the resource and method. */
function describePage({ language, resourceNames, methodName }) {
  const names = [...resourceNames, ...(methodName === undefined ? [] : [methodName])];
  return `${names.join('.') || 'overview'} (${language})`;
}

/** Lists the samples of one snippet key, each with the method it belongs to. */
function listSamples(snippetKey) {
  return Object.entries(sdk.snippets[snippetKey] ?? {}).flatMap(([stainlessPath, set]) =>
    Object.entries(set).map(([name, { content }]) => ({
      snippet: `${snippetKey} ${name}`,
      stainlessPath,
      content,
    })),
  );
}

function toSampleProblem({ snippet, stainlessPath }, message) {
  return { kind: 'sampleInvalid', snippet, stainlessPath, message };
}

/** Parses every curl sample with `bash -n`, which runs nothing: one process each, so that no sample hides another. */
async function checkCurlSamples() {
  const samples = listSamples('http.curl');
  if (samples.length === 0) {
    return [];
  }
  // A bash that cannot parse an empty script says nothing about the samples: on Windows the one on PATH can be the
  // launcher of WSL, with no Linux that has a bash behind it.
  if (bash === '' || (await runTool(bash, ['-n'], ''))?.exitCode !== 0) {
    return [{ kind: 'toolMissing', tool: 'bash' }];
  }
  const found = new Array(samples.length).fill(null);
  let nextIndex = 0;
  const parseNext = async () => {
    while (nextIndex < samples.length) {
      const index = nextIndex++;
      const outcome = await runTool(bash, ['-n'], samples[index].content);
      if (outcome.exitCode !== 0 || outcome.stderr.includes('here-document')) {
        found[index] = toSampleProblem(samples[index], firstLine(outcome.stderr));
      }
    }
  };
  await Promise.all(Array.from({ length: availableParallelism() }, parseNext));
  return found.filter((problem) => problem !== null);
}

/** Parses every PowerShell sample in one PowerShell 7 process. */
async function checkPowerShellSamples() {
  const samples = listSamples('http.powershell');
  if (samples.length === 0) {
    return [];
  }
  // ASCII only, so the console's encoding does not matter.
  const input = JSON.stringify(samples.map(({ content }) => content)).replace(
    /[\u0080-\uffff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  const outcome = await runTool(
    pwsh,
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', powerShellParser],
    input,
  );
  if (outcome === null) {
    return [{ kind: 'toolMissing', tool: 'pwsh' }];
  }
  if (outcome.exitCode !== 0) {
    throw new Error(`PowerShell could not parse the samples: ${outcome.stderr}`);
  }
  return outcome.stdout
    .split(/\r?\n/)
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
    .map(({ index, message }) => toSampleProblem(samples[index], message));
}

function firstLine(text) {
  return text.trim().split(/\r?\n/)[0] ?? '';
}

/** Runs a program with no shell; `null` when it is not installed. */
function runTool(command, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: {
        ...process.env,
        LC_ALL: 'C',
        POWERSHELL_TELEMETRY_OPTOUT: '1',
        POWERSHELL_UPDATECHECK: 'Off',
      },
      windowsHide: true,
    });
    const outcome = { exitCode: null, stdout: '', stderr: '' };
    child.stdout.setEncoding('utf8').on('data', (chunk) => (outcome.stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk) => (outcome.stderr += chunk));
    child.on('error', (error) => (error.code === 'ENOENT' ? resolve(null) : reject(error)));
    child.on('close', (exitCode) => resolve({ ...outcome, exitCode }));
    // A program that stops before it has read everything is judged by its exit code.
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });
}
