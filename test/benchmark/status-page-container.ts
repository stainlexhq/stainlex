import { execFileSync } from 'node:child_process';
import { platform } from 'node:os';

import { type IProcessPlace, TestProcess } from '../e2e/f50-cli-process.ts';
import type { IStatusHost } from '../e2e/f50-support.ts';

/** How large the machine is that the container stands for. */
export interface IMachineSize {
  /** `--memory` of Docker. There is no swap. */
  readonly memory: string;
  /** `--cpus` of Docker. */
  readonly cpus: string;
}

/** Runs `docker`, and gives what it printed. */
function docker(...args: readonly string[]): string {
  return execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 64_000_000 });
}

/** The folder of the server in the container. It is a volume, since a folder of Windows or macOS is far slower than a disk. */
const folder = '/state';

/** Whether Docker runs on this machine itself, and not in a virtual machine as on Windows and macOS. */
const sharesNetwork = platform() === 'linux';

/** Hands on what the server calls on "this machine" to the machine of the test, and stays until it is ended. */
const forward = `setInterval(() => {}, 60_000);
const net = require('node:net');
for (const port of process.argv.slice(1)) net.createServer((from) => {
  const to = net.connect(port, 'host.docker.internal');
  from.pipe(to).pipe(from);
  for (const end of [from, to]) end.on('error', () => { from.destroy(); to.destroy(); });
}).listen(port, '127.0.0.1');`;

/** Reads rows of the database beside the server. */
const readRowsScript = `const { DatabaseSync } = require('node:sqlite');
const [path, sql, ...values] = process.argv.slice(1);
console.log(JSON.stringify(new DatabaseSync(path, { readOnly: true }).prepare(sql).all(...values)));`;

/**
 * A server in a container of the image, on a machine as small as a test wants it (F50, task 1810). It needs Docker and an image of
 * this branch, which CI builds.
 *
 * @remarks
 * A second container has the ports and the files. It is not in the memory of the first, and through it the server finds the store, the
 * mail provider and the listed pages under the addresses of this machine. On Linux both use the network of the machine, where those
 * addresses hold already.
 */
export class StatusContainer implements IStatusHost {
  private readonly name = `stainlex-f50-load-${String(process.pid)}`;
  private readonly sideName = `${this.name}-side`;

  /**
   * @param image - the image.
   * @param size - the machine.
   * @param hostFolder - the folder of the server on this machine, whose files it starts from.
   */
  constructor(
    private readonly image: string,
    private readonly size: IMachineSize,
    private readonly hostFolder: string,
  ) {}

  /**
   * Makes what the server needs, and copies its folder.
   *
   * @param ownPorts - the ports of the server.
   * @param calledPorts - the ports of this machine that it calls.
   */
  open(ownPorts: readonly number[], calledPorts: readonly number[]): void {
    const network = sharesNetwork
      ? ['--network', 'host']
      : [
          ...ownPorts.flatMap((port) => ['--publish', `127.0.0.1:${String(port)}:${String(port)}`]),
          ...['--add-host', 'host.docker.internal:host-gateway'],
        ];
    docker(
      ...['run', '--detach', '--name', this.sideName, '--volume', `${this.name}:${folder}`],
      ...[...network, '--env', 'NODE_OPTIONS=', '--entrypoint', 'node', this.image, '-e', forward],
      ...(sharesNetwork ? [] : calledPorts.map(String)),
    );
    docker('cp', `${this.hostFolder}/.`, `${this.sideName}:${folder}`);
    docker('exec', '--user', 'root', this.sideName, 'chown', '-R', 'node:node', folder);
  }

  /** @inheritdoc */
  start(args: readonly string[], { environment }: IProcessPlace): TestProcess {
    const variables = Object.entries(environment).flatMap(([name, value]) => [
      ...['--env', `${name}=${this.toInside(value)}`],
    ]);
    const { cpus, memory } = this.size;
    const network = sharesNetwork ? 'host' : `container:${this.sideName}`;
    const line = [
      ...['run', '--rm', '--name', this.name, '--network', network],
      ...['--memory', memory, '--memory-swap', memory, '--cpus', cpus],
      ...['--volume', `${this.name}:${folder}`, '--workdir', folder, ...variables, this.image],
      ...args.map((arg) => this.toInside(arg)),
    ];
    return new TestProcess('docker', line, { folder: this.hostFolder, environment: {} });
  }

  /** @inheritdoc */
  readRows<T>(databasePath: string, sql: string, values: readonly string[]): T[] {
    const path = this.toInside(databasePath);
    const answer = docker(
      'exec',
      this.sideName,
      'node',
      '-e',
      readRowsScript,
      path,
      sql,
      ...values,
    );
    return JSON.parse(answer) as T[];
  }

  /** @returns a file of the folder. */
  readFile(name: string): string {
    return docker('exec', this.sideName, 'cat', `${folder}/${name}`);
  }

  /** Makes an empty file in the folder. */
  writeFile(name: string): void {
    docker('exec', this.sideName, 'touch', `${folder}/${name}`);
  }

  /** @returns what the kernel says of the memory of the container: the most it had, the files it read included, and whether it ran out. */
  describeMemory(): string {
    const files = ['memory.peak', 'memory.events', 'memory.stat'].map(
      (file) => `/sys/fs/cgroup/${file}`,
    );
    return docker('exec', this.name, 'cat', ...files)
      .split('\n')
      .filter((line) => /^(?:\d+|(?:anon|file|oom|oom_kill) \d+)$/u.test(line))
      .join(', ');
  }

  /** Deletes the containers and the volume. */
  close(): void {
    for (const line of [
      ['rm', '--force', this.name, this.sideName],
      ['volume', 'rm', '--force', this.name],
    ]) {
      docker(...line);
    }
  }

  /** @returns a text with the folder of the server as the container has it. */
  private toInside(text: string): string {
    return text
      .replaceAll(this.hostFolder, folder)
      .replace(new RegExp(String.raw`^${folder}[\\/]`, 'u'), `${folder}/`);
  }
}
