import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type IClientSource,
  type ICodeModules,
  type ICodeResult,
  type ICodeTool,
  type ICodeToolParts,
  type IDenoSearch,
  type IFakePetstore,
  type IPermissions,
  type IPetstoreClient,
  type IToolResult,
  loadCodeModules,
  type StartProcess,
  startFakePetstore,
  takeFreePlace,
  type TakePlace,
} from './mcp-code-session.js';
import { buildPetstoreServer, removePetstoreServer, seededDeno } from './mcp-petstore.js';

/**
 * The code tool of the generated MCP server and its runner (F31, M9 task 747; D192), against the compiled server of a
 * generated SDK, on a path with a space and letters outside ASCII.
 */

const scratchName = 'mcp tool é 店';
const apiKey = 'sk-live-0123456789abcdef';
const webhookSecret = 'whsec_0123456789';

let modules: ICodeModules;
let petstore: IFakePetstore;
let folder: string;

const done: ICodeResult = { isError: false, value: 'done', log: '', errors: '' };

/** Creates the tool, with its own way to run code unless one is given. */
function createTool(
  permissions: IPermissions = {},
  parts?: ICodeToolParts,
  takePlace: TakePlace = takeFreePlace,
): ICodeTool {
  const { createCodeTool, createCallPolicy, mcpMethods, ApiClient } = modules;
  const policy = createCallPolicy(mcpMethods, permissions);
  const clientSource: IClientSource = {
    callerOptions: [],
    getClient: () => new ApiClient(),
  };
  return createCodeTool(policy, clientSource, takePlace, parts);
}

function execute(
  code: string,
  { tool = createTool(), signal = new AbortController().signal } = {},
): Promise<IToolResult> {
  return tool.call({ code }, signal);
}

const readText = ({ content }: IToolResult): string => content.map(({ text }) => text).join('\n');

/** Whether a process is still there. */
function isAlive(pid: number | undefined): boolean {
  try {
    return pid !== undefined && process.kill(pid, 0);
  } catch {
    return false;
  }
}

/** A logger that writes nothing. */
const silentLogger = {
  child: (): object => silentLogger,
  debug: (): object => silentLogger,
  info: (): object => silentLogger,
};

/** Lowers a limit for one spec. */
async function withLimits<Result>(
  limits: Partial<ICodeModules['sandboxLimits']>,
  act: () => Promise<Result>,
): Promise<Result> {
  const { sandboxLimits } = modules;
  const before = { ...sandboxLimits };
  try {
    Object.assign(sandboxLimits, limits);
    return await act();
  } finally {
    Object.assign(sandboxLimits, before);
  }
}

/** The tests of the API client that a caller over HTTP gets. */
function describeHttpCallerClient(): void {
  describe('the client of an HTTP caller', () => {
    const createClient = (given?: Readonly<Record<string, string>>): IPetstoreClient => {
      const options = given === undefined ? undefined : new Map(Object.entries(given));
      return new modules.ApiClientSource(silentLogger, false, options).getClient();
    };

    it('has no credential of the server once the caller gives one', () => {
      expect(createClient({ apiKey: 'sk-caller' })).toMatchObject({
        apiKey: 'sk-caller',
        webhookSecret: null,
        // No credential, so it is still the server's.
        region: 'eu',
      });
      // One of them is enough, and then the rest must come from the caller too.
      expect(() => createClient({ webhookSecret: 'whsec-caller' })).toThrow(
        /also needs x-petstore-api-key/u,
      );
    });

    it("has the server's when the caller gives none", () => {
      const callers: ReadonlyArray<Readonly<Record<string, string>> | undefined> = [
        undefined,
        {},
        { region: 'us' },
      ];
      for (const given of callers) {
        expect(createClient(given)).toMatchObject({ apiKey, webhookSecret });
      }
      expect(createClient({ region: 'us' }).region).toBe('us');
    });

    it('keeps the default of an option that the server has no value for', () => {
      vi.stubEnv('PETSTORE_WEBHOOK_SECRET', '');
      // Withheld, it would be `null`, and an option of the API that has a default would lose it.
      expect(createClient({ apiKey: 'sk-caller' })).toMatchObject({ apiKey: 'sk-caller' });
      expect(createClient({ apiKey: 'sk-caller' }).webhookSecret).not.toBe(webhookSecret);
    });

    it.each([
      ['asks for a new sign-in when the API refuses its token', 'sk-caller', 1],
      ['asks for none when it is another credential', 'sk-other', 0],
    ])('%s, also in what the client sends itself', async (_, watched, count) => {
      petstore.answer = (response): void => {
        response.writeHead(401).end();
      };
      const askForSignIn = vi.fn(() => true);
      const tokenWatch = new modules.TokenWatch(watched, askForSignIn);
      const given = new Map([['apiKey', 'sk-caller']]);
      const source = new modules.ApiClientSource(silentLogger, false, given, tokenWatch);
      const client = source.getClient();
      await expect(client.request({ method: 'get', path: '/pets' })).rejects.toThrow(/401/u);
      tokenWatch.finish({ content: [] });

      expect(askForSignIn).toHaveBeenCalledTimes(count);
    });

    it('names the header to send only over HTTP', () => {
      vi.stubEnv('PETSTORE_API_KEY', '');

      expect(() => createClient({})).toThrow(/PETSTORE_API_KEY.*x-petstore-api-key/u);
      expect(() => createClient()).toThrow(/PETSTORE_API_KEY(?!.*x-petstore)/u);
    });

    it('sends a user who signed in on a page back to it, and names no header', () => {
      const createForPage = (given: Readonly<Record<string, string>>): IPetstoreClient => {
        const options = new Map(Object.entries(given));
        return new modules.ApiClientSource(
          silentLogger,
          false,
          options,
          undefined,
          'page',
        ).getClient();
      };

      // The operator has set one, which a user who signs in does not get.
      expect(() => createForPage({ webhookSecret: 'whsec-caller' })).toThrow(
        /needs apiKey.*[Ss]ign in again(?!.*(?:header|x-petstore))/u,
      );
      vi.stubEnv('PETSTORE_API_KEY', '');
      expect(() => createForPage({})).toThrow(
        /needs apiKey.*[Ss]ign in again(?!.*(?:header|x-petstore|whoever))/u,
      );
    });
  });
}

/** The test of an answer that the gate cuts off, when the code has its start already. */
function describeCutAnswer(): void {
  it('says that an answer was cut off, also when the code catches the error', async () => {
    petstore.answer = (response): void => {
      response.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' });
      response.end(gzipSync(Buffer.alloc(65 * 1024 * 1024, ' ')));
    };
    const result = await execute(
      `async function run(client) { return client.pets.list().then(() => 'read', () => 'caught'); }`,
    );

    expect(readText(result)).toMatch(/caught[^]*larger than 64 MB[^]*filter/u);
  });
}

/** The tests of the memory that code may take, in its heap and beside it. */
function describeMemoryLimit(): void {
  describe('the memory of a run', () => {
    it('stops code that fills the memory', async () => {
      const result = await execute(`async function run() {
        const all: string[][] = [];
        while (true) all.push(Array.from({ length: 100000 }, (_, index) => 'item ' + index));
      }`);

      expect(result.isError).toBe(true);
      expect(readText(result)).toMatch(/more than 512 MB of memory.*1024 MB in all/u);
    });

    it('stops code whose buffers fill the memory, which are not in its heap', async () => {
      const result = await withLimits({ processMegabytes: 700 }, () =>
        execute(`async function run() {
          const all: Uint8Array[] = [];
          while (all.length < 100) {
            all.push(new Uint8Array(10_000_000).fill(1));
            await new Promise((next) => setTimeout(next, 50));
          }
          return all.length;
        }`),
      );

      expect(result.isError).toBe(true);
      expect(readText(result)).toMatch(/700 MB in all.*page by page/u);
    });

    it('runs no code when its memory cannot be read', async () => {
      // Says it is a process that is not there, and repeats what it is sent.
      const program = `console.log('process 2147483644'); process.stdin.pipe(process.stdout);`;
      const tool = createTool(
        {},
        {
          resolveDeno: () => Promise.resolve(''),
          runSandbox: (run) =>
            modules.runSandbox(run, (_command, _args, options) =>
              spawn(process.execPath, ['-e', program], options),
            ),
        },
      );

      expect(readText(await execute('', { tool }))).toMatch(/cannot read how much memory/u);
    });

    it.each(
      process.platform === 'win32' ? ['win32' as const] : ['linux' as const, 'darwin' as const],
    )('reads the memory of a process until it ends, as on %s', async (platform) => {
      const program = `let all; process.stdin.once('data', () => (all = Buffer.alloc(200_000_000, 1)));`;
      const child = spawn(process.execPath, ['-e', program]);
      const readings: number[] = [];
      let isEnded = false;
      modules.watchMemory(
        child.pid ?? 0,
        {
          onReading: (megabytes) => readings.push(megabytes),
          onEnd: () => (isEnded = true),
        },
        platform,
      );
      try {
        await vi.waitFor(() => {
          expect(readings).not.toHaveLength(0);
        }, 30_000);
        const [first = 0] = readings;
        child.stdin.write('allocate');

        await vi.waitFor(() => {
          expect(readings.at(-1)).toBeGreaterThan(first + 150);
        }, 30_000);
        expect(isEnded).toBe(false);
      } finally {
        child.kill();
      }
      await vi.waitFor(() => {
        expect(isEnded).toBe(true);
      }, 30_000);
    });
  });
}

describe('the code tool (F31, M9 task 747)', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    modules = loadCodeModules(await buildPetstoreServer(scratchName));
    petstore = await startFakePetstore();
    folder = mkdtempSync(join(tmpdir(), 'stainlex deno é '));
  }, 300_000);

  beforeEach(() => {
    vi.stubEnv('PETSTORE_API_KEY', apiKey);
    vi.stubEnv('PETSTORE_WEBHOOK_SECRET', webhookSecret);
    vi.stubEnv('PETSTORE_BASE_URL', petstore.url);
    vi.stubEnv('PETSTORE_REGION', 'eu');
    vi.stubEnv('DENO_PATH', seededDeno);
    petstore.calls.length = 0;
    petstore.answer = null;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await petstore.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    removePetstoreServer(scratchName);
  });

  describeHttpCallerClient();

  describe('before Deno starts', () => {
    it.each([
      ['client.pets.delete("1")', 'client.pets.delete'],
      ['client\n  .pets\n  ?.delete("1")', 'client.pets.delete'],
      ['client.vaults.rotate()', 'client.vaults.rotate'],
    ])('rejects a blocked method before starting deno: %s', async (call, name) => {
      const parts = { resolveDeno: vi.fn(), runSandbox: vi.fn() };
      const tool = createTool({ blockedMethods: ['^pets\\.delete$'] }, parts);
      const result = await execute(`async function run(client) { ${call}; }`, { tool });

      expect(result.isError).toBe(true);
      expect(readText(result)).toContain(name);
      expect(readText(result)).toMatch(/not run.*change its permissions/u);
      expect(parts.resolveDeno).not.toHaveBeenCalled();
      expect(parts.runSandbox).not.toHaveBeenCalled();
    });

    it('lets a method pass whose name only starts like a blocked one', async () => {
      const parts = {
        resolveDeno: vi.fn().mockResolvedValue('deno'),
        runSandbox: vi.fn().mockResolvedValue(done),
      };
      const tool = createTool({ blockedMethods: ['^pets\\.delete$'] }, parts);
      await execute('async function run(client) { client.pets.deleteAll(); }', { tool });

      expect(parts.runSandbox).toHaveBeenCalledOnce();
    });

    it('says that it is busy when no place comes free, and gives each place back', async () => {
      const leave = vi.fn();
      const parts = {
        resolveDeno: vi.fn(() => Promise.resolve('deno')),
        runSandbox: vi.fn(() => Promise.resolve(done)),
      };
      const busy = createTool({}, parts, () => Promise.resolve(undefined));

      expect(readText(await execute('async function run() {}', { tool: busy }))).toMatch(
        /busy.*again/u,
      );
      expect(parts.resolveDeno).not.toHaveBeenCalled();

      const free = createTool({}, parts, () => Promise.resolve(leave));
      await execute('async function run() {}', { tool: free });
      parts.runSandbox.mockRejectedValueOnce(new Error('broken'));
      await expect(execute('async function run() {}', { tool: free })).rejects.toThrow('broken');
      expect(leave).toHaveBeenCalledTimes(2);
    });

    it('refuses a call without code', async () => {
      const result = await createTool().call({}, new AbortController().signal);

      expect(result).toMatchObject({ isError: true });
      expect(readText(result)).toContain('"code"');
    });

    it('annotates execute read-only only for GET-only permissions', () => {
      const isReadOnly = (permissions: IPermissions): boolean | undefined =>
        createTool(permissions).definition.annotations?.readOnlyHint;

      expect(isReadOnly({ allowHttpGets: true })).toBe(true);
      expect(isReadOnly({ allowedMethods: ['^pets\\.(list|retrieve)$'] })).toBe(true);
      expect(isReadOnly({})).toBe(false);
      expect(isReadOnly({ allowHttpGets: true, allowedMethods: ['create'] })).toBe(false);
    });

    it('does not call an API of GETs read-only while code may send it anything', () => {
      const { createCallPolicy, createCodeTool, ApiClient } = modules;
      const list = {
        callName: 'client.pets.list',
        name: 'pets.list',
        httpMethod: 'get',
        httpPath: '/pets',
        isExposed: true,
      };
      const isReadOnly = (permissions: IPermissions): boolean | undefined =>
        createCodeTool(
          createCallPolicy([list], permissions),
          { callerOptions: [], getClient: () => new ApiClient() },
          takeFreePlace,
        ).definition.annotations?.readOnlyHint;

      expect(isReadOnly({})).toBe(false);
      expect(isReadOnly({ allowHttpGets: true })).toBe(true);
    });

    it('says how to write the code and where to look the methods up', () => {
      const { description } = createTool().definition;

      expect(description).toContain('async function run(client)');
      expect(description).toContain('search_docs');
    });
  });

  describe('finding Deno', () => {
    const programName = process.platform === 'win32' ? 'deno.exe' : 'deno';

    /** Puts an empty program in a folder of its own. */
    const placeProgram = (name: string): string => {
      const path = join(folder, name, programName);
      mkdirSync(join(folder, name), { recursive: true });
      writeFileSync(path, '');
      return path;
    };
    const search = (parts: Partial<IDenoSearch>): string =>
      modules.findDeno({
        environment: {},
        platform: process.platform,
        findInstalled: () => undefined,
        ...parts,
      });

    it('finds deno through DENO_PATH, the optional dependency, then PATH', () => {
      const configured = placeProgram('configured');
      const installed = placeProgram('installed');
      const onPath = placeProgram('on path');
      const PATH = [join(folder, 'absent'), join(folder, 'on path')].join(delimiter);
      const findInstalled = (): string => installed;

      const environment = { DENO_PATH: configured, PATH };
      expect(search({ environment, findInstalled })).toBe(configured);
      expect(search({ environment: { PATH }, findInstalled })).toBe(installed);
      expect(search({ environment: { PATH } })).toBe(onPath);
      expect(search({ environment: { Path: PATH } })).toBe(onPath);
    });

    it('says how to get deno when none is found', () => {
      // A relative entry is one more way to find nothing: it would name a program in whatever folder is worked on.
      expect(() => search({ environment: { PATH: `.${delimiter}bin` } })).toThrow(
        /optional dependencies.*install Deno 2\.9 or later from https:.*DENO_PATH/u,
      );
    });

    it.each(['deno', 'C:\\absent\\deno.exe', '/absent/deno'])(
      'does not pass over a wrong DENO_PATH: %s',
      (path) => {
        const onPath = placeProgram('passed over');
        const environment = { DENO_PATH: path, PATH: join(onPath, '..') };

        expect(() => search({ environment })).toThrow(/DENO_PATH is ".*full path/u);
      },
    );

    it('refuses a deno below 2.9', async () => {
      const { checkDenoVersion } = modules;
      const check = (version: string): Promise<void> =>
        checkDenoVersion(version, () => Promise.resolve(`deno ${version} (stable)\nv8 1`));

      await expect(check('2.8.3')).rejects.toThrow(/is 2\.8\.3.*needs 2\.9 or later.*DENO_PATH/u);
      await expect(check('1.46.3')).rejects.toThrow(/1\.46\.3/u);
      await expect(check('2.9.0')).resolves.toBeUndefined();
      await expect(check('2.10.1')).resolves.toBeUndefined();
      await expect(check('3.0.0')).resolves.toBeUndefined();
      await expect(checkDenoVersion('x', () => Promise.resolve('bun 1.0'))).rejects.toThrow(
        /unknown version/u,
      );
      await expect(checkDenoVersion(seededDeno)).resolves.toBeUndefined();
    });

    it('tells the model when there is no Deno, and holds no credential', async () => {
      vi.stubEnv('DENO_PATH', join(folder, 'absent', programName));
      const result = await execute('async function run() {}');

      expect(result.isError).toBe(true);
      expect(readText(result)).toMatch(/DENO_PATH/u);
      expect(readText(result)).not.toContain(apiKey);
    });
  });

  describe('running code', () => {
    it('gives the value, the errors and the log in blocks of their own', async () => {
      const result = await execute(`async function run(client) {
        console.log('looking', { at: 'pets' });
        console.error('careful');
        const pets = await client.pets.list();
        return pets.map((pet) => pet.name);
      }`);

      expect(result).toEqual({
        isError: false,
        content: [
          { type: 'text', text: '[\n  "Rex",\n  "Tom"\n]' },
          { type: 'text', text: 'Errors:\ncareful' },
          { type: 'text', text: "Log:\nlooking { at: 'pets' }" },
        ],
      });
      expect(petstore.calls[0]?.headers.authorization).toBe(`Bearer ${apiKey}`);
    });

    it('starts one Deno for each call, and hands it nothing private', async () => {
      const starts: Array<Parameters<StartProcess>> = [];
      const tool = createTool(
        {},
        {
          resolveDeno: () => Promise.resolve(seededDeno),
          runSandbox: (run) =>
            modules.runSandbox(run, (...call) => {
              starts.push(call);
              return spawn(...call);
            }),
        },
      );
      vi.stubEnv('SOMETHING_ELSE', 'private');
      const readRegion = `async function run() { return (globalThis as any).Deno.env.get('PETSTORE_REGION'); }`;

      expect(readText(await execute(readRegion, { tool }))).toBe('eu');
      await execute('async function run() { return 1; }', { tool });
      expect(starts).toHaveLength(2);
      for (const [, args, options] of starts) {
        const environment = options.env ?? {};
        expect(Object.keys(environment)).toEqual(
          expect.arrayContaining(['PETSTORE_REGION', 'DENO_DIR']),
        );
        expect(JSON.stringify([args, environment])).not.toMatch(
          /private|SOMETHING_ELSE|sk-live|whsec|API_KEY|WEBHOOK/u,
        );
        expect(args.filter((arg) => arg.startsWith('--allow-net'))).toEqual([
          expect.stringMatching(/^--allow-net=127\.0\.0\.1:\d+$/u),
        ]);
      }
    });

    it('sends what an HTTP caller set in place of its own, and shows the code neither', async () => {
      const { createCodeTool, createCallPolicy, mcpMethods, ApiClient } = modules;
      const clientSource = {
        callerOptions: [{ name: 'region', sentHeader: 'X-Region' }],
        getClient: (): IPetstoreClient => new ApiClient({ region: 'of-the-caller' }),
      };
      const tool = createCodeTool(createCallPolicy(mcpMethods, {}), clientSource, takeFreePlace);
      const result = await execute(
        `async function run(client) {
          await client.pets.retrieve('1', { headers: { 'x-region': 'of-the-code' } });
          await client.pets.retrieve('1');
          return client.region;
        }`,
        { tool },
      );

      expect(readText(result)).toBe('held-by-the-mcp-server');
      expect(petstore.calls.map(({ headers }) => headers['x-region'])).toEqual([
        'of-the-caller',
        'of-the-caller',
      ]);
    });

    it('never shows a credential or a terminal sequence', async () => {
      const name = '\u001b]0;title\u0007\u001b[31mred\u009b2J\u0000';
      petstore.answer = (response): void => {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ id: apiKey, name }));
      };
      const result = await execute(`async function run(client) {
        const pet = await client.pets.retrieve('1');
        console.log(pet.name, client.apiKey, client.webhookSecret);
        return pet.name + pet.id;
      }`);

      expect(result.isError).toBe(false);
      expect(readText(result)).toContain('red');
      expect(readText(result)).toContain('held-by-the-mcp-server');
      expect(readText(result)).not.toMatch(/[^\P{Cc}\n]|sk-live|whsec|title/u);
    });

    it.each(['\u001b]', '\u001b]a', '\u001b[1;', '\u009d', ';#'])(
      'cleans hostile output in time that grows with its length alone: %j',
      async (unit) => {
        // As much as a sandbox may write, forged past the limits of the program in it.
        const value = `\u001b${unit.repeat(1_800_000 / unit.length)}`;
        const tool = createTool(
          {},
          {
            resolveDeno: () => Promise.resolve(''),
            runSandbox: () => Promise.resolve({ ...done, value }),
          },
        );
        const start = performance.now();
        await execute('', { tool });

        expect(performance.now() - start).toBeLessThan(5000);
      },
    );

    it('cuts a long result and a long log, and says so', async () => {
      const result = await execute(
        `async function run() { console.log('l'.repeat(200000)); return 'v'.repeat(200000); }`,
      );

      expect(readText(result).length).toBeLessThanOrEqual(100_010);
      expect(readText(result)).toMatch(/Cut: more than 100000 characters.*fields/u);
    });

    it('stops code that runs too long', async () => {
      const result = await withLimits({ runMilliseconds: 6000 }, () =>
        execute('async function run() { while (true) {} }'),
      );

      expect(result.isError).toBe(true);
      expect(readText(result)).toMatch(/longer than 6 seconds.*several calls/u);
    });

    it('stops code that writes too much', async () => {
      const result = await execute(`async function run() {
        const { process } = globalThis as any;
        while (true) {
          process.stdout.write('x'.repeat(65536));
          await new Promise((next) => setTimeout(next));
        }
      }`);

      expect(result.isError).toBe(true);
      expect(readText(result)).toMatch(/wrote too much/u);
    });

    describeCutAnswer();
    describeMemoryLimit();

    it('stops everything that was started when the call is cancelled', async () => {
      const controller = new AbortController();
      const pids: Array<number | undefined> = [];
      // A Deno started through another program, as a version manager does it.
      const wrapper = `const child = require('child_process').spawn(process.argv[1], process.argv.slice(2), { stdio: 'inherit' });
        child.on('exit', (code) => process.exit(code ?? 1));
        process.stderr.write('pid ' + child.pid + ';');`;
      const tool = createTool(
        {},
        {
          resolveDeno: () => Promise.resolve(seededDeno),
          runSandbox: (run) =>
            modules.runSandbox(run, (command, args, options) => {
              const child = spawn(process.execPath, ['-e', wrapper, command, ...args], options);
              pids.push(child.pid);
              child.stderr?.on('data', (chunk: Buffer) => {
                pids.push(Number(/pid (\d+);/u.exec(chunk.toString())?.[1]));
              });
              return child;
            }),
        },
      );
      const call = execute(
        'async function run(client) { await client.pets.list(); while (true) {} }',
        { tool, signal: controller.signal },
      );
      await vi.waitFor(() => {
        expect(petstore.calls).toHaveLength(1);
      }, 60_000);
      expect(pids.filter(isAlive)).toHaveLength(2);
      controller.abort();

      expect(readText(await call)).toContain('cancelled');
      await vi.waitFor(() => {
        expect(pids.filter(isAlive)).toEqual([]);
      }, 10_000);
    });

    it('says what happened when Deno does not start', async () => {
      const tool = createTool(
        {},
        {
          resolveDeno: () => Promise.resolve(''),
          runSandbox: (run) => modules.runSandbox({ ...run, denoPath: join(folder, 'absent') }),
        },
      );

      expect(readText(await execute('', { tool }))).toMatch(/did not start \(ENOENT\).*DENO_PATH/u);
    });
  });
});
