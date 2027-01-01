import type { ChildProcess, SpawnOptions } from 'node:child_process';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

/** One text of an answer. */
export interface IToolText {
  type: string;
  text: string;
}

/** What a tool of the generated MCP server answers. */
export interface IToolResult {
  isError?: boolean;
  content: IToolText[];
}

/** One tool, as `mcp-tool.ts` declares it. */
export interface ICodeTool {
  definition: { name: string; description: string; annotations?: { readOnlyHint?: boolean } };
  call: (input: { code?: string; intent?: string }, signal: AbortSignal) => Promise<IToolResult>;
}

/** The permissions of `methods-resolver.ts`. */
export interface IPermissions {
  allowHttpGets?: boolean;
  allowedMethods?: readonly string[];
  blockedMethods?: readonly string[];
}

/** The policy of `methods-resolver.ts`, as far as the specs only hand it on. */
export interface ICallPolicy {
  mayRun: (httpMethod: string, path: string) => boolean;
}

/** What `code-worker.cts` writes. */
export interface ICodeResult {
  isError: boolean;
  value: string;
  log: string;
  errors: string;
}

/** One run, as `code-tool-runner.ts` takes it. */
export interface ICodeRun {
  denoPath: string;
  request: {
    code: string;
    gateUrl: string;
    heldCredentials: readonly string[];
    allowedCalls: readonly string[];
  };
  gatePort: number;
  signal: AbortSignal;
}

/** The client of the generated petstore SDK. */
export interface IPetstoreClient {
  baseURL: string;
  apiKey: string | null;
  webhookSecret: string | null;
  region: string | null;
  /** Sends a request itself, as code outside the sandbox does. */
  request: (options: object) => Promise<object>;
  /** Builds a request, with the credentials. */
  buildRequest: (options: object) => Promise<object>;
}

/** An open gate, as `code-gate.ts` gives it. */
export interface ICodeGate {
  port: number;
  url: string;
  problems: ReadonlySet<string>;
  close: () => Promise<void>;
}

/** The mask of `secret-mask.ts`. */
export interface ISecretMask {
  add: (value: string) => void;
}

/** Where `deno-path.ts` looks. */
export interface IDenoSearch {
  environment: Readonly<Record<string, string>>;
  platform: NodeJS.Platform;
  findInstalled: () => string | undefined;
}

/** Starts a process, as `code-tool-runner.ts` calls it. */
export type StartProcess = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess;

/** What replaces the tool's own way to run code. */
export interface ICodeToolParts {
  resolveDeno: () => Promise<string>;
  runSandbox: (run: ICodeRun) => Promise<ICodeResult>;
}

/** The limits of `code-limits.ts`, which a spec may lower for a while. */
export interface ISandboxLimits {
  runMilliseconds: number;
  requestMilliseconds: number;
  resultCharacters: number;
  heapMegabytes: number;
  processMegabytes: number;
}

/** What is told of a process's memory, as `memory-watch.ts` declares it. */
export interface IMemoryListener {
  onReading: (megabytes: number) => void;
  onEnd: () => void;
}

/** An option an HTTP caller set, as far as the tool reads `ClientOption` of `caller.ts`. */
export interface ICallerOption {
  name: string;
  sentHeader: string | null;
}

/** What learns whether the API refuses a caller's token, as `token-watch.ts` declares it. */
export interface ITokenWatch {
  finish: (result: IToolResult) => IToolResult;
}

/** What gives the tool its client, as `ApiClientSource` of `api-client.ts` does. */
export interface IClientSource {
  callerOptions: readonly ICallerOption[];
  getClient: () => IPetstoreClient;
}

/** Waits for a place to run code in, as `code-run-places.ts` gives it: nothing when the server is busy. */
export type TakePlace = (signal: AbortSignal) => Promise<(() => void) | undefined>;

/** Always has a place. */
export const takeFreePlace: TakePlace = () => Promise.resolve(() => undefined);

/** The compiled modules of the generated server that the specs load. */
export interface ICodeModules {
  createCodeTool: (
    policy: ICallPolicy,
    clientSource: IClientSource,
    takePlace: TakePlace,
    parts?: ICodeToolParts,
  ) => ICodeTool;
  runSandbox: (run: ICodeRun, start?: StartProcess) => Promise<ICodeResult>;
  watchMemory: (pid: number, listener: IMemoryListener, platform?: NodeJS.Platform) => () => void;
  openCodeGate: (options: {
    client: IPetstoreClient;
    policy: ICallPolicy;
    mask: ISecretMask;
  }) => Promise<ICodeGate>;
  createCallPolicy: (methods: readonly object[], permissions: IPermissions) => ICallPolicy;
  findDeno: (search?: IDenoSearch) => string;
  checkDenoVersion: (path: string, readVersion?: () => Promise<string>) => Promise<void>;
  mcpMethods: readonly object[];
  sandboxLimits: ISandboxLimits;
  /** Gives the client from the environment and what an HTTP caller gave, by the option's name. */
  ApiClientSource: new (
    logger: Readonly<Record<string, () => object>>,
    isDebug: boolean,
    given?: ReadonlyMap<string, string>,
    tokenWatch?: ITokenWatch,
    credentialPlace?: 'headers' | 'page',
  ) => IClientSource;
  TokenWatch: new (token: string, askForSignIn: () => boolean) => ITokenWatch;
  ApiClient: new (options?: {
    defaultHeaders?: Readonly<Record<string, string>>;
    region?: string;
  }) => IPetstoreClient;
  clientHeaders: Readonly<Record<string, string>>;
  SecretMask: new () => ISecretMask;
}

/**
 * Loads the compiled modules of a generated server.
 *
 * @param serverDirectory - the server's directory, built by `buildPetstoreServer`.
 * @returns their exports, in one object.
 */
export function loadCodeModules(serverDirectory: string): ICodeModules {
  const load = createRequire(join(serverDirectory, 'dist/index.js'));
  const names = [
    'api-client',
    'code-tool',
    'code-tool-runner',
    'code-gate',
    'methods-resolver',
    'deno-path',
    'methods',
    'code-limits',
    'code-settings',
    'server-settings',
    'secret-mask',
    'token-watch',
    'memory-watch',
  ];
  return Object.assign({}, ...names.map((name) => load(`./${name}.js`) as object)) as ICodeModules;
}

/** One request the petstore received. */
export interface IReceivedCall {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** Answers a request once its body has arrived. */
export type AnswerCall = (response: ServerResponse, call: IReceivedCall) => void;

/** A petstore on this machine. */
export interface IFakePetstore {
  /** The base URL of the API, whose path is `/v1`. */
  url: string;
  calls: IReceivedCall[];
  /** Answers in place of the default, which is a pet, or a list of two for `/pets`. */
  answer: AnswerCall | null;
  close(): Promise<void>;
}

const answerWithPets: AnswerCall = (response, { url }) => {
  const pets = [
    { id: '1', name: 'Rex' },
    { id: '2', name: 'Tom' },
  ];
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(/\/pets(?:\?|$)/u.test(url) ? pets : pets[0]));
};

/** Reads the whole body of a request. */
async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Starts a petstore that records what it is sent. */
export async function startFakePetstore(): Promise<IFakePetstore> {
  const petstore: IFakePetstore = {
    url: '',
    calls: [],
    answer: null,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
  const server = createServer((request, response) => {
    void readBody(request).then(
      (body) => {
        const { method = '', url = '', headers } = request;
        const call = { method, url, headers, body };
        petstore.calls.push(call);
        (petstore.answer ?? answerWithPets)(response, call);
      },
      // The gate broke the request off.
      () => undefined,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  petstore.url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`;
  return petstore;
}
