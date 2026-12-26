import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  buildPetstoreServer,
  removePetstoreServer,
  repositoryRoot,
  seededDeno,
} from './mcp-petstore.js';

/**
 * The spike of the generated MCP server's code sandbox (F31, M9 task 777; D192, D195): one `deno run` for each call, on
 * a path with a space and a letter outside ASCII, with a request on stdin, a line of JSON on stdout, and no way out but
 * one port of this machine. It runs on Windows and on Linux (CI), and prints how long a call takes.
 */

const scratchName = 'mcp spike é';

/** The smallest program that shows the shape: it loads the SDK and TypeScript, checks and runs the code it is given. */
const worker = `
// TypeScript reads a dozen variables as it loads, and Deno throws for each that is not allowed.
Object.defineProperty(process, 'env', { value: {} });
const ts = require('typescript');
const { Petstore } = require('petstore');
(async () => {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  const { code, gateUrl } = JSON.parse(text);
  const name = __dirname.replaceAll('\\\\', '/') + '/submitted.cts';
  const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.Node16, moduleResolution: ts.ModuleResolutionKind.Node16, strict: true, noEmit: true, skipLibCheck: true, types: [] };
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (file) => file === name || fileExists(file);
  host.readFile = (file) => (file === name ? code : readFile(file));
  host.getSourceFile = (file, ...rest) => file === name ? ts.createSourceFile(file, code, ...rest) : getSourceFile(file, ...rest);
  const program = ts.createProgram([name], options, host);
  const mistakes = program.getSemanticDiagnostics(program.getSourceFile(name)).map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '));
  const client = new Petstore({ apiKey: 'stand-in', region: null, webhookSecret: null, baseURL: gateUrl });
  const outputText = ts.transpile(code, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  let value;
  try { value = await new Function('exports', outputText + ';return run')({})(client); } catch (error) { value = error.name + ': ' + error.message; }
  process.stdout.write(JSON.stringify({ value, mistakes }) + '\\n', () => process.exit(0));
})();
`;

interface ISpikeAnswer {
  value: unknown;
  mistakes: string[];
}

let serverDirectory: string;
let gate: Server;
let gatePort: number;
let received: IncomingHttpHeaders = {};

/** Runs code in a Deno of its own, and gives its answer with the time the whole call took. */
async function run(code: string): Promise<ISpikeAnswer & { milliseconds: number; stderr: string }> {
  const start = performance.now();
  const readable = ['dist', 'package.json', 'node_modules']
    .map((name) => join(serverDirectory, name))
    .concat(['dist', 'package.json'].map((name) => join(serverDirectory, '../..', name)))
    .concat(join(repositoryRoot, 'node_modules'));
  const child = spawn(
    seededDeno,
    [
      'run',
      '--no-prompt',
      '--no-config',
      '--no-remote',
      '--deny-import',
      '--node-modules-dir=manual',
      `--allow-read=${readable.join(',')}`,
      `--allow-net=127.0.0.1:${String(gatePort)}`,
      '--allow-env=PETSTORE_LOG',
      '--v8-flags=--max-old-space-size=512',
      join(serverDirectory, 'dist/spike-worker.cjs'),
    ],
    {
      cwd: serverDirectory,
      env: {
        ...(process.platform === 'win32' ? { SystemRoot: 'C:\\Windows' } : {}),
        // A file, not a folder: Deno then keeps its caches in memory.
        DENO_DIR: join(serverDirectory, 'dist/spike-worker.cjs'),
        NO_COLOR: '1',
      },
      windowsHide: true,
    },
  );
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (chunk: Buffer) => (output.stdout += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output.stderr += chunk.toString()));
  child.stdin.end(JSON.stringify({ code, gateUrl: `http://127.0.0.1:${String(gatePort)}/secret` }));
  await new Promise((resolve) => child.once('close', resolve));
  const milliseconds = Math.round(performance.now() - start);
  const line = output.stdout.trim();
  expect(line, output.stderr).toMatch(/^\{.*\}$/u);
  return { ...(JSON.parse(line) as ISpikeAnswer), milliseconds, stderr: output.stderr };
}

describe('the sandbox spike (F31, M9 task 777)', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    serverDirectory = await buildPetstoreServer(scratchName);
    writeFileSync(join(serverDirectory, 'dist/spike-worker.cjs'), worker);
    gate = createServer((request, response) => {
      received = request.headers;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify([{ id: '1', name: request.url }]));
    });
    await new Promise<void>((resolve) => gate.listen(0, '127.0.0.1', resolve));
    gatePort = (gate.address() as AddressInfo).port;
  }, 300_000);

  afterAll(async () => {
    gate.closeAllConnections();
    await new Promise((resolve) => gate.close(resolve));
    removePetstoreServer(scratchName);
  });

  it('runs typed code against the generated SDK through one port, cold and warm', async ({
    annotate,
  }) => {
    const code = `import type { Petstore } from 'petstore';
      async function run(client: Petstore) { const pets = await client.pets.list(); return pets.map(({ name }) => name); }`;
    const runs = [await run(code), await run(code), await run(code)];

    for (const { value, mistakes, stderr } of runs) {
      expect(mistakes).toEqual([]);
      expect(value).toEqual(['/secret/pets']);
      expect(stderr).toBe('');
    }
    expect(received.authorization).toBe('Bearer stand-in');
    await annotate(
      `One call of the code sandbox on ${process.platform}: ${runs.map(({ milliseconds }) => `${String(milliseconds)} ms`).join(', ')}`,
    );
  });

  it.each([
    ['another host', `fetch('http://example.com/')`, /NotCapable.*net access/u],
    ['another port', `Deno.connect({ hostname: '127.0.0.1', port: 1 })`, /NotCapable.*net access/u],
    [
      'a remote import',
      `new Function('return import("https://esm.sh/leak?secret")')()`,
      /--no-remote/u,
    ],
    ['a variable', `Deno.env.get('PATH')`, /NotCapable.*env access/u],
    ['a file', `Deno.readTextFile('../../stainless.yml')`, /NotCapable.*read access/u],
    ['a written file', `Deno.writeTextFile('x', '')`, /NotCapable.*write access/u],
    ['another program', `new Deno.Command(Deno.execPath()).output()`, /NotCapable.*run access/u],
    [
      'storage for a later call',
      `localStorage.setItem('a', 'b')`,
      /Error|AlreadyExists|NotADirectory/u,
    ],
  ])('refuses %s', async (_, expression, refusal) => {
    const { value } = await run(`async function run() { return await ${expression}; }`);

    expect(value).toMatch(refusal);
  });
});
