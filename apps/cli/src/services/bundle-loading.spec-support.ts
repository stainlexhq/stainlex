import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EnvService } from '@stainlex/core';

import type { IMcpStdioSession } from '../../../../test/support/interfaces/i-mcp-stdio-session.js';
import { createMcpStdioSession } from '../../../../test/support/mcp-stdio-session.mjs';

/** Names the file the preloaded recorder appends to. */
const logVariable = 'STAINLEX_SPEC_LOAD_LOG';

/** How long a command that stays up may take from its start to its first work. */
const startTimeoutMs = 60_000;

/** How long one MCP request may take: a build on a machine other lanes load. */
const mcpRequestTimeoutMs = 80_000;

/** What the recorder writes at a process's first work: a monitor's first check file read, or the status database opened. */
const firstWork = 'first work';

/** Preloaded into the CLI: logs each file Node loads as a module, and the first work. */
const recorder = `data:text/javascript,${encodeURIComponent(`
  import fs from 'node:fs';
  import { registerHooks, syncBuiltinESMExports } from 'node:module';
  const { appendFileSync, readFileSync } = fs;
  const log = (line) => appendFileSync(process.env.${logVariable}, line + '\\n');
  registerHooks({ load: (url, context, next) => { log(url); return next(url, context); } });
  fs.readFileSync = (path, ...rest) => {
    if (String(path).endsWith('.monitor.yml')) log('${firstWork}');
    return readFileSync(path, ...rest);
  };
  const sqlite = process.getBuiltinModule('node:sqlite');
  const { DatabaseSync } = sqlite;
  sqlite.DatabaseSync = class extends DatabaseSync {
    constructor(...args) {
      log('${firstWork}');
      super(...args);
    }
  };
  syncBuiltinESMExports();
`)}`;

/** The cards fixture: a config and a spec whose responses declare schemas. */
const cardsDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/monitor/cards/', import.meta.url),
);

/** What a command loaded, in order. */
export interface ILoadedModules {
  /** The source files the loaded chunks hold, and the installed files loaded beside them. */
  readonly sources: readonly string[];
  /** The chunks that were loaded, by file name. */
  readonly chunks: readonly string[];
  /** The files loaded after the first work. */
  readonly afterFirstWork: readonly string[];
}

/** A command that ran to its end. */
export interface IFinishedRun extends ILoadedModules {
  readonly exitCode: number | null;
  /** What it wrote to stderr, so a wrong exit code explains itself. */
  readonly stderr: string;
}

/**
 * A project to run a CLI bundle in: a config, a spec, and a check that needs the SDK model, against a local server that
 * also answers as the S3 store of the run history.
 */
export class BundleProject {
  /** The path of every request the server got. */
  readonly requests: string[] = [];

  private readonly directory = mkdtempSync(join(tmpdir(), 'stainlex-bundle-loading-'));

  private readonly logPath = join(this.directory, 'loads.log');

  private readonly server = createServer((request, response) => {
    this.requests.push(`${request.method ?? ''} ${request.url ?? ''}`);
    request.resume();
    response.setHeader('content-type', 'application/json').end('[]');
  });

  /** @param bundle - the bundle's `stainlex.mjs`. */
  constructor(private readonly bundle: string) {}

  /** Starts the server and writes the project. */
  async open(): Promise<void> {
    await once(this.server.listen(0, '127.0.0.1'), 'listening');
    cpSync(cardsDirectory, this.directory, { recursive: true });
    mkdirSync(join(this.directory, '.stainlex'));
    writeFileSync(
      join(this.directory, '.stainlex', 'workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.yml',
        stainless_config: '../stainlex.yml',
        targets: { typescript: { output_path: '../sdk' } },
      }),
    );
    mkdirSync(join(this.directory, 'monitors'));
    writeFileSync(
      join(this.directory, 'monitors', 'cards.monitor.yml'),
      JSON.stringify({
        name: 'cards',
        schedule: { every: '1h' },
        steps: [
          {
            request: { method: 'GET', url: `${this.origin}/cards` },
            assert: [{ matchesSchema: true }],
          },
        ],
      }),
    );
  }

  /** Stops the server and removes the project. */
  close(): void {
    this.server.close();
    rmSync(this.directory, { recursive: true, force: true });
  }

  /**
   * Runs a command to its end.
   *
   * @param args - the CLI's arguments.
   * @returns its exit code and what it loaded.
   */
  run(...args: string[]): Promise<IFinishedRun> {
    return this.runIn(this.directory, ...args);
  }

  /** Runs a command to its end in another folder, as {@link run} does. */
  async runIn(directory: string, ...args: string[]): Promise<IFinishedRun> {
    const child = this.start(args, directory);
    let stderr = '';
    child.stderr?.on('data', (chunk) => (stderr += String(chunk)));
    await once(child, 'close');
    return { ...this.readLoads(), exitCode: child.exitCode, stderr };
  }

  /**
   * Starts `stainlex mcp`, that may write files, with a client connected over its stdin and stdout.
   *
   * @returns the session; the caller closes it.
   */
  startMcp(): Promise<IMcpStdioSession> {
    return createMcpStdioSession({
      command: process.execPath,
      args: [this.bundle, 'mcp', '--allow', 'write', '--toolsets', 'all'],
      cwd: this.directory,
      env: {},
      requestTimeoutMs: mcpRequestTimeoutMs,
    });
  }

  /**
   * Takes one chunk out of the bundle while an action runs, as an upgrade does, and puts it back.
   *
   * @param pattern - matches the chunk's name.
   * @param action - what runs without it.
   * @returns what the action returned.
   */
  async withoutChunk<TResult>(pattern: RegExp, action: () => Promise<TResult>): Promise<TResult> {
    const directory = dirname(this.bundle);
    const name = readdirSync(directory).find((file) => pattern.test(file));
    if (name === undefined) {
      throw new Error(`The bundle has no chunk ${String(pattern)}.`);
    }
    renameSync(join(directory, name), join(directory, `${name}.gone`));
    try {
      return await action();
    } finally {
      renameSync(join(directory, `${name}.gone`), join(directory, name));
    }
  }

  /**
   * Runs a command that stays up, with an S3 history and no state of an earlier run, until the server has got its
   * first S3 write; then kills it.
   *
   * @param args - the CLI's arguments.
   * @param afterStart - called every poll until then; `monitor serve` is asked for a run there.
   * @returns what it had loaded.
   */
  async runUntilHistoryIsWritten(
    args: readonly string[],
    afterStart: () => Promise<unknown> = () => Promise.resolve(),
  ): Promise<ILoadedModules> {
    this.requests.length = 0;
    rmSync(join(this.directory, '.stainlex', 'monitor-state.json'), { force: true });
    const child = this.start([...args, '--history', 's3://bucket/history']);
    const exited = once(child, 'exit');
    try {
      await this.waitUntil(child, `stainlex ${args.join(' ')} to write its history`, async () => {
        await afterStart();
        return this.requests.some((request) => request.startsWith('PUT /bucket/'));
      });
    } finally {
      child.kill('SIGKILL');
      await exited;
    }
    return this.readLoads();
  }

  /**
   * Runs `status serve` with a folder as its page's store and S3 for the backups and the monitor's history, until its
   * admin says that it is healthy and has drawn a page; then kills it.
   *
   * @param port - the port of the admin, a free one.
   * @returns what it had loaded.
   */
  async serveStatusPage(port: number): Promise<ILoadedModules> {
    const directory = mkdtempSync(join(this.directory, 'status-'));
    writeFileSync(
      join(directory, 'status.yml'),
      [
        'publicUrl: https://status.example.com',
        'adminUrl: https://admin.example.net',
        'publishTo: ./page',
        'backupTo: s3://bucket/backup',
        'monitorHistory: s3://bucket/history',
        '',
      ].join('\n'),
    );
    const child = this.start(
      ['status', 'serve', '--admin-port', String(port), '--state', 'db'],
      directory,
    );
    const exited = once(child, 'exit');
    const admin = `http://127.0.0.1:${String(port)}`;
    try {
      await this.waitUntil(
        child,
        'stainlex status serve to get healthy',
        async () => (await fetch(`${admin}/healthz`).catch(() => null))?.ok === true,
      );
      await fetch(admin);
    } finally {
      child.kill('SIGKILL');
      await exited;
    }
    return this.readLoads();
  }

  /** Asks every 100 ms whether a running command got somewhere; throws, with what it printed, when it ends or never does. */
  private async waitUntil(
    child: ChildProcess,
    what: string,
    isDone: () => Promise<boolean>,
  ): Promise<void> {
    let stderr = '';
    child.stderr?.on('data', (chunk) => (stderr += String(chunk)));
    const deadline = performance.now() + startTimeoutMs;
    while (!(await isDone())) {
      if (child.exitCode !== null || performance.now() > deadline) {
        throw new Error(`Waited in vain for ${what}: ${stderr} ${this.requests.join(', ')}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  private get origin(): string {
    const address = this.server.address();
    return `http://127.0.0.1:${String(typeof address === 'object' ? address?.port : 0)}`;
  }

  private start(args: readonly string[], directory = this.directory): ChildProcess {
    writeFileSync(this.logPath, '');
    return spawn(process.execPath, ['--import', recorder, this.bundle, ...args], {
      cwd: directory,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        ...new EnvService().resolveProcessEnvironment(),
        [logVariable]: this.logPath,
        AWS_REGION: 'eu-west-2',
        STAINLEX_MONITOR_S3_ENDPOINT: this.origin,
        STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'spec',
        STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'spec',
        STAINLEX_STATUS_BACKUP_S3_ENDPOINT: this.origin,
        STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID: 'spec',
        STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY: 'spec',
      },
    });
  }

  /** Reads the log; a chunk names the source files it holds in esbuild's `// <path>` comments. */
  private readLoads(): ILoadedModules {
    const lines = readFileSync(this.logPath, 'utf8').trim().split('\n');
    const isFile = (line: string): boolean => line.startsWith('file:');
    const sources = lines.filter(isFile).flatMap((url) => {
      const path = fileURLToPath(url);
      const isChunk = dirname(path) === dirname(this.bundle);
      return isChunk
        ? [...readFileSync(path, 'utf8').matchAll(/^\/\/ (\S+\.[cm]?[jt]s)$/gm)].map(
            ([, name]) => name ?? '',
          )
        : [path.replaceAll('\\', '/')];
    });
    const workIndex = lines.indexOf(firstWork);
    return {
      sources,
      chunks: lines.filter(isFile).map((url) => basename(url)),
      afterFirstWork:
        workIndex === -1
          ? []
          : lines
              .slice(workIndex)
              .filter(isFile)
              .map((url) => basename(url)),
    };
  }
}
