import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import type { IDocsSdkJson } from '../../packages/targets/docs/runtime/interfaces/i-docs-sdk-json.ts';
import { repositoryRoot } from './docs-site-e2e-support.ts';
import {
  createCheckerVenv,
  linkSdkIntoVenv,
  readPinnedPythonMinor,
  resolvePyrightCommand,
  runPyright,
} from './python-typecheck-support.js';

/** The name of the sample stainlex generates; every other one is the customer's own text (ruling R36). */
const generatedSampleName = 'default';

/** Each compiler's limit: one run over every sample of an API. */
const compilerTimeoutMs = 600_000;

const nodeRequire = createRequire(import.meta.url);

/** One generated sample of `sdk.json`, as the site shows it. */
export interface IGeneratedSample {
  /** Its method, as `sdk.json` names it. */
  readonly stainlessPath: string;
  /** The program. */
  readonly content: string;
}

/** Where a language's samples are compiled, and against what. */
export interface ISampleCompileRequest {
  /** The samples. */
  readonly samples: readonly IGeneratedSample[];
  /** The generated SDK. */
  readonly sdkPath: string;
  /** An empty folder of the compile's own. */
  readonly directory: string;
  /** The compiler's environment. */
  readonly environment: NodeJS.ProcessEnv;
}

/** Compiles a language's samples in one run, and lists what is wrong as `<method>: <error>`. */
export type SampleCompiler = (request: ISampleCompileRequest) => Promise<string[]>;

/**
 * Lists the samples stainlex generated for a snippet key.
 *
 * @param sdk - the site's document.
 * @param snippetKey - for example `typescript.default` or `http.curl`.
 */
export function listGeneratedSamples(sdk: IDocsSdkJson, snippetKey: string): IGeneratedSample[] {
  return Object.entries(sdk.snippets[snippetKey] ?? {}).flatMap(([stainlessPath, set]) => {
    const sample = set[generatedSampleName];
    return sample === undefined ? [] : [{ stainlessPath, content: sample.content }];
  });
}

/** Names a sample's unit by its place in the list, so no method's name has to be a file name. */
function toUnitName(index: number): string {
  return `sample_${String(index)}`;
}

/** Writes a file, with its folder. */
function writeUnit(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${content}\n`);
}

/** Runs a compiler and returns all it printed, and whether it passed. */
function runCompiler(
  command: string,
  args: readonly string[],
  { directory, environment }: ISampleCompileRequest,
): Promise<{ hasPassed: boolean; output: string }> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { cwd: directory, env: environment, timeout: compilerTimeoutMs, maxBuffer: 1 << 26 },
      (error, stdout, stderr) => {
        resolve({ hasPassed: error === null, output: `${stdout}${stderr}` });
      },
    );
  });
}

/**
 * Lists the lines that name a sample's unit, each with its method in the unit's place.
 *
 * @throws {Error} when the compiler failed and named no sample: it did not check them.
 */
function readErrors(
  { hasPassed, output }: { hasPassed: boolean; output: string },
  { samples }: ISampleCompileRequest,
): string[] {
  const errors = output.split(/\r?\n/u).flatMap((line) => {
    const index = /sample_(\d+)/u.exec(line)?.[1];
    const method = samples[Number(index)]?.stainlessPath;
    return index === undefined || method === undefined ? [] : [`${method}: ${line.trim()}`];
  });
  if (!hasPassed && errors.length === 0) {
    throw new Error(`the compiler named no sample:\n${output.slice(0, 5000)}`);
  }
  return hasPassed ? [] : errors;
}

/** Compiles TypeScript samples with `tsc`, under a user's `strict` ES module project. */
async function compileTypeScript(request: ISampleCompileRequest): Promise<string[]> {
  const { samples, sdkPath, directory } = request;
  const { name } = JSON.parse(readFileSync(join(sdkPath, 'package.json'), 'utf8')) as {
    name: string;
  };
  samples.forEach(({ content }, index) => {
    writeUnit(join(directory, `${toUnitName(index)}.ts`), content);
  });
  const compilerOptions = {
    strict: true,
    noEmit: true,
    target: 'es2022',
    // No DOM: the SDK's sources are compiled along, and they are written for Node's types alone.
    lib: ['es2022'],
    module: 'esnext',
    moduleResolution: 'bundler',
    moduleDetection: 'force',
    types: ['node'],
    typeRoots: [join(repositoryRoot, 'node_modules/@types')],
    paths: { [name]: [join(sdkPath, 'src/index.ts')] },
  };
  writeUnit(
    join(directory, 'tsconfig.json'),
    JSON.stringify({ compilerOptions, include: ['*.ts'] }),
  );
  const tsc = nodeRequire.resolve('typescript/bin/tsc');
  return readErrors(
    await runCompiler(process.execPath, [tsc, '-p', directory, '--pretty', 'false'], request),
    request,
  );
}

/** Type-checks Python samples with pyright, against the SDK installed in development mode. */
async function compilePython(request: ISampleCompileRequest): Promise<string[]> {
  const { samples, sdkPath, directory } = request;
  const project = join(directory, 'samples');
  samples.forEach(({ content }, index) => {
    writeUnit(join(project, `${toUnitName(index)}.py`), content);
  });
  writeUnit(join(project, 'pyrightconfig.json'), '{}');
  const python = await createCheckerVenv(directory, readPinnedPythonMinor(sdkPath));
  await linkSdkIntoVenv(python, sdkPath);
  const errors = await runPyright(resolvePyrightCommand(), python, project);
  return errors.length === 0
    ? []
    : readErrors({ hasPassed: false, output: errors.join('\n') }, request);
}

/** Builds and vets Go samples, one `main` package each, in a workspace with the SDK. */
async function compileGo(request: ISampleCompileRequest): Promise<string[]> {
  const { samples, sdkPath, directory } = request;
  // The seeded environment turns workspaces off; an empty value makes Go look for the one written here.
  const goRequest = { ...request, environment: { ...request.environment, GOWORK: '' } };
  const goVersion = /^go (\S+)$/mu.exec(readFileSync(join(sdkPath, 'go.mod'), 'utf8'))?.[1] ?? '';
  samples.forEach(({ content }, index) => {
    writeUnit(join(directory, toUnitName(index), 'main.go'), content);
  });
  writeUnit(join(directory, 'go.mod'), `module samples.invalid\n\ngo ${goVersion}`);
  writeUnit(
    join(directory, 'go.work'),
    `go ${goVersion}\n\nuse (\n\t${JSON.stringify(sdkPath.replaceAll('\\', '/'))}\n\t.\n)`,
  );
  const built = readErrors(await runCompiler('go', ['build', './...'], goRequest), request);
  return built.length > 0
    ? built
    : readErrors(await runCompiler('go', ['vet', './...'], goRequest), request);
}

/** The compiler of each SDK language. */
export const sampleCompilers: Readonly<Record<string, SampleCompiler>> = {
  typescript: compileTypeScript,
  python: compilePython,
  go: compileGo,
};
