/**
 * Runs submitted code inside the Deno sandbox. This is a program of its own: the server starts it once for each call,
 * writes one request to its stdin and reads one line of JSON from its stdout (`code-tool-types.ts`).
 *
 * Nothing here protects anything, because the code shares this process. What it may do is decided by the flags Deno is
 * started with (`code-tool-runner.ts`) and by the gate (`code-gate.ts`).
 */
// First, because the packages below read the environment as they load.
import './code-environment';

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, inspect } from 'node:util';
import * as ts from 'typescript';

import { requestLimitSeconds, sandboxLimits } from './code-limits';
import { credentialOptions } from './code-settings';
import { type CodeRequest, type CodeResult, cutText, securityHeader } from './code-tool-types';
import { createGateFetch } from './gate-fetch';
import { countEdits } from './methods-resolver';
import { ApiClient } from './server-settings';

const template = `async function run(client) {
  // Call the API with the client, then return what you need.
  return await client.get('/path');
}`;

/** What `run` is, whatever the code made it. */
type RunFunction = (client: ApiClient) => unknown;

/** Collects what the code writes to the console, up to the limit of a result. */
class CapturedConsole {
  readonly log: string[] = [];
  readonly errors: string[] = [];
  private length = 0;

  /** Puts itself in place of the console. */
  install(): void {
    const write =
      (lines: string[]) =>
      (...values: unknown[]): void => {
        this.add(lines, format(...values));
      };
    const [toLog, toErrors] = [write(this.log), write(this.errors)];
    Object.assign(console, {
      log: toLog,
      info: toLog,
      debug: toLog,
      dir: toLog,
      table: toLog,
      warn: toErrors,
      error: toErrors,
      trace: toErrors,
    });
  }

  private add(lines: string[], text: string): void {
    // One more than the limit, so that the cut is seen and said.
    const room = sandboxLimits.resultCharacters + 1 - this.length;
    if (room > 0) {
      lines.push(text.slice(0, room));
      this.length += text.length;
    }
  }
}

/** Says what is wrong with the code itself, in words for whoever wrote it. */
class CodeError extends Error {}

/** Checks the code, runs it, and gives what it returned. */
async function runCode(request: CodeRequest): Promise<unknown> {
  const code = annotateClient(request.code);
  const mistakes = checkTypes(code, request.allowedCalls);
  if (mistakes.length > 0) {
    throw new CodeError(
      `The code was not run, because it does not fit the SDK. Correct this and call execute again:\n\n${mistakes.join('\n\n')}`,
    );
  }
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const load = new Function('exports', 'require', `${outputText}\n;return run;`) as (
    exports: Record<string, unknown>,
    require: (name: string) => never,
  ) => RunFunction;
  const run = load({}, (name) => {
    throw new CodeError(
      `The code cannot import "${name}". Use the client that run is given, and plain JavaScript.`,
    );
  });
  return run(createClient(request));
}

/**
 * Finds `run` in the code and gives its first parameter the client's type, unless it has one.
 *
 * @throws CodeError with the template when there is no `run` that takes the client.
 */
function annotateClient(code: string): string {
  const file = ts.createSourceFile('code.ts', code, ts.ScriptTarget.ES2022, true);
  const run = findRun(file);
  if (run === undefined) {
    throw new CodeError(
      `The code has no function named run at its top level. Write it like this:\n\n${template}`,
    );
  }
  const parameter = run.parameters?.[0];
  if (parameter === undefined || parameter.type !== undefined || parameter.initializer !== undefined) {
    return code;
  }
  // An arrow function may leave out the parentheses, which a typed parameter needs.
  const isBare = !run.getChildren?.(file).some(({ kind }) => kind === ts.SyntaxKind.OpenParenToken);
  const [open, close] = isBare ? ['(', ')'] : ['', ''];
  const [start, end] = [parameter.getStart(file), parameter.end];
  return `${code.slice(0, start)}${open}${code.slice(start, end)}: ${clientType}${close}${code.slice(end)}`;
}

/** The client's type, as the code sees it from beside this file. */
const clientType = "import('./server-settings').ApiClient";

/** Finds the `run` a script declares at its top level. Its parameters are known when it is written as a function. */
function findRun(
  file: ts.SourceFile,
): Partial<Pick<ts.FunctionLikeDeclaration, 'parameters' | 'getChildren'>> | undefined {
  const functionDeclaration = file.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === 'run',
  );
  if (functionDeclaration !== undefined) {
    return functionDeclaration;
  }
  const variable = file.statements
    .flatMap((statement) =>
      ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [],
    )
    .find(({ name }) => name.getText(file) === 'run');
  const value = variable?.initializer;
  if (value !== undefined && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))) {
    return value;
  }
  return variable === undefined ? undefined : {};
}

/** Type-checks the code against the SDK, and describes each mistake with its line. */
function checkTypes(code: string, allowedCalls: readonly string[]): string[] {
  const path = join(__dirname, 'submitted-code.cts').replaceAll('\\', '/');
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.Node16,
    moduleResolution: ts.ModuleResolutionKind.Node16,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts', 'lib.dom.asynciterable.d.ts'],
    types: [],
    strict: true,
    useUnknownInCatchVariables: false,
    skipLibCheck: true,
    noEmit: true,
  };
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  const isCode = (name: string): boolean => name === path;
  host.fileExists = (name): boolean => isCode(name) || fileExists(name);
  host.readFile = (name): string | undefined => (isCode(name) ? code : readFile(name));
  host.getSourceFile = (name, languageVersion, ...rest): ts.SourceFile | undefined =>
    isCode(name) ?
      ts.createSourceFile(name, code, languageVersion, true)
    : getSourceFile(name, languageVersion, ...rest);
  const program = ts.createProgram([path], options, host);
  const file = program.getSourceFile(path);
  if (file === undefined) {
    throw new Error('The type check did not start.');
  }
  return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)]
    .filter(({ code: mistake }) => !isImplicitAny(mistake))
    .map((diagnostic) => describeMistake(diagnostic, file, allowedCalls));
}

/**
 * Whether a diagnostic only asks for a type. The code need not be typed itself. The option that asks is left on, because
 * without it an empty array is one that nothing can be added to.
 */
function isImplicitAny(code: number): boolean {
  return code >= 7000 && code < 7100;
}

/** The codes of "Property ... does not exist", without and with a suggestion. */
const unknownPropertyCodes = new Set([2339, 2551]);

function describeMistake(
  { code, start = 0, messageText }: ts.Diagnostic,
  file: ts.SourceFile,
  allowedCalls: readonly string[],
): string {
  const line = file.getLineAndCharacterOfPosition(start).line;
  const source = (file.text.split('\n')[line] ?? '').trim().replace(`: ${clientType}`, '');
  const message = ts.flattenDiagnosticMessageText(messageText, '\n').replaceAll(clientType, 'the client');
  if (!unknownPropertyCodes.has(code)) {
    return `Line ${line + 1}: ${message}\n  ${source}`;
  }
  // The compiler's own suggestion is left out, because it may name a method the code cannot call.
  const own = message.replace(/ Did you mean .*$/s, '');
  const call = readCall(file, start);
  return `Line ${line + 1}: ${own}${call === undefined ? '' : describeNearest(call, allowedCalls)}\n  ${source}`;
}

/** Reads the whole name, such as `client.users.lst`, that ends in the property at a position. */
function readCall(file: ts.SourceFile, position: number): string | undefined {
  let found: string | undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && node.name.getStart(file) === position) {
      found = node.getText(file).replace(/\s|\?/g, '');
      return;
    }
    if (node.pos <= position && position < node.end) {
      ts.forEachChild(node, visit);
    }
  };
  visit(file);
  return found;
}

/** Names the methods whose names are most like one that does not exist. Only methods the code may call are named. */
function describeNearest(call: string, allowedCalls: readonly string[]): string {
  // The code may call its client by another name, so only what follows it is compared.
  const toComparable = (name: string): string =>
    name
      .replace(/^[^.]*\./, '')
      .replace(/[^\p{L}\p{N}]/gu, '')
      .toLowerCase();
  const wanted = toComparable(call);
  const nearest = allowedCalls
    .map((name) => ({ name, distance: countEdits(wanted, toComparable(name)) }))
    .filter(({ name, distance }) => distance <= Math.max(3, toComparable(name).length / 2))
    .sort((one, other) => one.distance - other.distance)
    .slice(0, 3)
    .map(({ name }) => name);
  return nearest.length === 0 ?
      ' Look it up with search_docs.'
    : ` The nearest methods are ${nearest.join(', ')}.`;
}

/**
 * Creates the client the code gets. It has a stand-in for each credential, and for whatever else an HTTP caller set. It
 * sends every request to the gate, which puts the real values in.
 */
function createClient({ gateUrl, heldCredentials }: CodeRequest): ApiClient {
  class SandboxClient extends ApiClient {}
  Object.defineProperties(SandboxClient, { name: { value: ApiClient.name } });
  // What the client would do with a credential. It has none, so it only says which one the method asks for.
  Object.defineProperties(SandboxClient.prototype, {
    authHeaders: {
      value: (options: { __security?: unknown }): Promise<Record<string, string>> =>
        Promise.resolve(
          options.__security === undefined ? {} : { [securityHeader]: JSON.stringify(options.__security) },
        ),
    },
    authQuery: { value: () => Promise.resolve(undefined) },
    validateHeaders: { value: () => undefined },
  });
  // One the server lacks too is null, or the client would look for it in the environment.
  const standIns = Object.fromEntries<string | null>([
    ...credentialOptions.map(({ name }) => [name, null] as const),
    ...heldCredentials.map((name) => [name, 'held-by-the-mcp-server'] as const),
  ]);
  return new SandboxClient({
    ...standIns,
    baseURL: gateUrl,
    timeout: requestLimitSeconds * 1000,
    fetch: createGateFetch(gateUrl),
  });
}

/** Writes a value as the model should read it: as JSON where that says it all. */
function toText(value: unknown): string {
  if (value === undefined || value === '') {
    return 'The code returned nothing. Return a value from run to see it here.';
  }
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2) ?? inspect(value);
  } catch {
    // A value with a cycle or a bigint in it.
    return inspect(value, { depth: 6 });
  }
}

/** Says why the code failed, and what else to call when it called a method that is not there. */
function toFailureText(error: unknown, allowedCalls: readonly string[]): string {
  if (error instanceof CodeError) {
    return error.message;
  }
  const text = error instanceof Error ? `${error.name}: ${error.message}` : inspect(error);
  const missing = /^TypeError: ([\w$]+(?:\.[\w$]+)+) is not a function/.exec(text)?.[1];
  if (missing !== undefined) {
    return `${text}.${describeNearest(missing, allowedCalls)}`;
  }
  return error instanceof Error && error.name === 'NotCapable' ?
      `${text}\nCode here can only call the API, through the client. It has no files, no environment, no other programs and no other network.`
    : text;
}

/** Reads the request, which is all there is on stdin. */
async function readRequest(): Promise<CodeRequest> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as CodeRequest;
}

async function main(): Promise<void> {
  const request = await readRequest();
  const captured = new CapturedConsole();
  captured.install();
  let value = '';
  let isError = false;
  try {
    value = toText(await runCode(request));
  } catch (error) {
    isError = true;
    captured.errors.push(toFailureText(error, request.allowedCalls));
  }
  const limit = sandboxLimits.resultCharacters;
  const result: CodeResult = {
    isError,
    value: cutText(value, limit),
    log: cutText(captured.log.join('\n'), limit),
    errors: cutText(captured.errors.join('\n'), limit),
  };
  // On a line of its own, whatever the code has written before it.
  writeFileSync(1, `\n${JSON.stringify(result)}\n`);
  // Whatever the code left running ends here.
  process.exit(0);
}

void main();
