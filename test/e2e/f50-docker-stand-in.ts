import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import type { IStatusServeJsonReport } from '../../apps/cli/src/interfaces/i-status-serve-json-report.js';
import { describeEnvironment, type IProcessPlace, TestProcess } from './f50-cli-process.ts';

const image = 'ghcr.io/stainlexhq/stainlex-status';

/** A line that runs a command beside the server, with the variables that the terminal passes on by name. */
const inStatusPattern = /^compose exec (?:-e \w+ )*status stainlex status /u;

/** What was typed after `docker`, and where. */
interface IDockerLine {
  args: string[];
  folder: string;
  /** The values of the variables that it names with `-e`. */
  variables: Record<string, string>;
}

/** What the terminal shows for it. */
interface IDockerAnswer {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

const done: IDockerAnswer = { exitCode: 0, stdout: '', stderr: '' };

/** The server of one folder. */
interface IStandInServer {
  process: TestProcess;
  /** Its admin on this machine, in place of the proxy of `compose.yml`. */
  adminAddress: string;
}

/**
 * Stands before the real `docker`, and runs the command line of this branch in place of the published image (F50, task 1777). So
 * no image is built or downloaded, and what a person types stays as it is. The image itself, with the proxy of `compose.yml`,
 * is for `docker/status/smoke-test.sh`, which the release runs.
 *
 * @remarks
 * It knows the lines of the quickstarts and no other, so that a new one fails until somebody has decided what it is here. The
 * program that is typed only passes its line on: a server that it started itself would keep the terminal open on Windows.
 */
export class DockerStandIn {
  private readonly servers = new Map<string, IStandInServer>();
  private readonly listener: Server;

  /**
   * @param answers - the variables that answer the questions of `init`, since nobody can type into a test's terminal.
   * @param network - the variables that lead every container to the stand-in for another host.
   */
  private constructor(
    private readonly answers: Readonly<Record<string, string>>,
    private readonly network: Readonly<Record<string, string>>,
  ) {
    this.listener = createServer((request, response) => {
      readLine(request)
        .then((line) => this.run(line))
        .catch((error: unknown) => ({ ...done, exitCode: 125, stderr: `${String(error)}\n` }))
        .then((answer) => response.end(JSON.stringify(answer)))
        .catch((error: unknown) => response.destroy(error instanceof Error ? error : undefined));
    });
  }

  /** Opens one. Its parameters are those of the constructor. */
  static async open(
    answers: Readonly<Record<string, string>>,
    network: Readonly<Record<string, string>> = {},
  ): Promise<DockerStandIn> {
    const standIn = new DockerStandIn(answers, network);
    await new Promise<void>((resolve) => {
      standIn.listener.listen(0, '127.0.0.1', resolve);
    });
    return standIn;
  }

  /** Puts the program `docker` into the folder of programs of a terminal. */
  async install(programs: string): Promise<void> {
    const { port } = this.listener.address() as AddressInfo;
    const script = join(programs, 'docker.mjs');
    await writeFile(
      script,
      `const args = process.argv.slice(2);
const names = args.filter((_word, place) => args[place - 1] === '-e');
const variables = Object.fromEntries(names.map((name) => [name, process.env[name]]));
const body = JSON.stringify({ args, folder: process.cwd(), variables });
const answer = await (await fetch('http://127.0.0.1:${String(port)}/', { method: 'POST', body })).json();
process.stdout.write(answer.stdout);
process.stderr.write(answer.stderr);
process.exitCode = answer.exitCode ?? 1;
`,
    );
    const [node, path] = [process.execPath, script].map((one) => one.replaceAll('\\', '/'));
    const shell = `#!/bin/sh\nexec '${node ?? ''}' '${path ?? ''}' "$@"\n`;
    await writeFile(join(programs, 'docker'), shell, { mode: 0o755 });
    await writeFile(join(programs, 'docker.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);
  }

  /** @returns where the admin of a folder answers. @throws Error when no server runs there. */
  findAdmin(folder: string): string {
    const server = this.servers.get(folder);
    if (server === undefined) throw new Error(`No server runs in ${folder}.`);
    return server.adminAddress;
  }

  /** Ends every server. */
  async close(): Promise<void> {
    await Promise.all([...this.servers.values()].map(({ process }) => process.kill()));
    await new Promise((resolve) => {
      this.listener.close(resolve);
      this.listener.closeAllConnections();
    });
  }

  private async run({ args, folder, variables }: IDockerLine): Promise<IDockerAnswer> {
    const line = args.join(' ');
    if (args[0] === 'run') {
      const place = { folder, environment: this.answers };
      return TestProcess.startStatus(readImageCommand(args.slice(1)), place).ended;
    }
    if (line === 'compose up -d --wait') return this.startServer(folder);
    if (line === 'compose up -d --force-recreate') {
      await this.servers.get(folder)?.process.kill();
      return this.startServer(folder);
    }
    if (line === 'compose down --volumes') return this.removeServer(folder);
    const start = inStatusPattern.exec(line)?.[0];
    if (start !== undefined) {
      this.findAdmin(folder);
      const command = args
        .slice(start.trim().split(' ').length)
        .map((word) => toOwnPath(folder, word));
      const { environment } = await this.describeContainer(folder);
      const place = { folder, environment: { ...environment, ...variables } };
      return TestProcess.startStatus([...command, ...stateOf(folder)], place).ended;
    }
    return this.handleFile(args, folder);
  }

  /** Copies a file into the container, or deletes one there. @throws Error for any other line. */
  private async handleFile(args: readonly string[], folder: string): Promise<IDockerAnswer> {
    const line = args.join(' ');
    const [, from, to] = /^compose cp (\S+) status:(\/tmp\/\S+)$/u.exec(line) ?? [];
    const gone = /^compose exec status rm (\/tmp\/\S+)$/u.exec(line)?.[1];
    if (from !== undefined && to !== undefined) {
      await mkdir(join(volumeOf(folder), 'tmp'), { recursive: true });
      await copyFile(join(folder, from), toOwnPath(folder, to));
      return done;
    }
    if (gone === undefined) throw new Error(`This line of docker is not known here: ${line}`);
    await rm(toOwnPath(folder, gone));
    return done;
  }

  /** @returns where a command of the service `status` runs, and what it knows. */
  private async describeContainer(folder: string): Promise<IProcessPlace> {
    const { environment } = await readContainer(folder);
    return { folder, environment: { ...environment, ...this.network } };
  }

  private async startServer(folder: string): Promise<IDockerAnswer> {
    const place = await this.describeContainer(folder);
    await mkdir(volumeOf(folder), { recursive: true });
    const serve = ['serve', ...stateOf(folder), '--admin-port', '0', '--format', 'json'];
    const process = TestProcess.startStatus(serve, place);
    const { adminPort } = await process.readDocument<IStatusServeJsonReport>();
    this.servers.set(folder, { process, adminAddress: `http://127.0.0.1:${String(adminPort)}` });
    return done;
  }

  private async removeServer(folder: string): Promise<IDockerAnswer> {
    await this.servers.get(folder)?.process.kill();
    this.servers.delete(folder);
    await rm(volumeOf(folder), { recursive: true, maxRetries: 10, retryDelay: 200 });
    return done;
  }
}

/** @returns the folder that is the volume `status-state`. */
export function volumeOf(folder: string): string {
  return join(folder, 'status-state');
}

/** @returns a word as it is, but for a file in `/tmp` of the container: that is in the folder of the volume here. */
function toOwnPath(folder: string, word: string): string {
  return word.startsWith('/tmp/') ? join(volumeOf(folder), word) : word;
}

function stateOf(folder: string): string[] {
  return ['--state', join(volumeOf(folder), 'status.sqlite')];
}

async function readLine(request: IncomingMessage): Promise<IDockerLine> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as IDockerLine;
}

/** @returns what the image is to run. @throws Error for another image, or an option that means nothing here. */
function readImageCommand(words: readonly string[]): string[] {
  const end = words.indexOf(image);
  const options = words.slice(0, end === -1 ? 0 : end).join(' ');
  // Bash on Windows rewrites the paths of an argument, `/work` too.
  if (!/^--rm (?:-it )?(?:--user \d+:\d+ )?-v .+[:;].*work$/u.test(options)) {
    throw new Error(`This is not known here: docker run ${words.join(' ')}`);
  }
  return words.slice(end + 1);
}

/** Reads what the service `status` of the written `compose.yml` runs with: the variables of `.env`. */
async function readContainer(folder: string): Promise<IProcessPlace> {
  const compose = await readFile(join(folder, 'compose.yml'), 'utf8');
  if (!compose.includes(`image: ${image}:`) || !existsSync(join(folder, 'status.yml'))) {
    throw new Error('init has not written the files of the page.');
  }
  const lines = await readFile(join(folder, '.env'), 'utf8');
  const variables = [...lines.matchAll(/^(\w+)=(?:'(.*)'|(.*))$/gmu)];
  const environment = Object.fromEntries(
    variables.map(([, name = '', quoted, plain = '']) => [name, quoted ?? plain]),
  );
  return { folder, environment: describeEnvironment({ folder, environment }) };
}
