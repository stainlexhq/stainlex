import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { repositoryRoot } from './e2e-support.js';
import {
  cliPath,
  describeEnvironment,
  type IProcessPlace,
  TestProcess,
} from './f50-cli-process.ts';

/** A block of commands in the guide. */
export interface IGuideBlock {
  /** The heading it is under. */
  heading: string;
  /** What the guide says it is for: `sh` or `powershell`. */
  language: string;
  /** Its commands, each as it is typed, with its line breaks. */
  commands: string[];
}

/** @returns the blocks that a person types, in the guide's order. */
function readBlocks(markdown: string): IGuideBlock[] {
  const blocks: IGuideBlock[] = [];
  let heading = '';
  let open: { language: string; indent: number; lines: string[] } | null = null;
  for (const line of markdown.split('\n')) {
    const fence = /^( *)```(\w*)$/u.exec(line);
    if (open === null) {
      heading = /^#+ (.+)$/u.exec(line)?.[1] ?? heading;
      if (fence !== null) {
        open = { indent: fence[1]?.length ?? 0, language: fence[2] ?? '', lines: [] };
      }
    } else if (fence === null) {
      open.lines.push(line.slice(open.indent));
    } else {
      const { language, lines } = open;
      blocks.push({ heading, language, commands: toCommands(language, lines) });
      open = null;
    }
  }
  return blocks;
}

/** Cuts a block into commands. In `sh` each begins with the prompt `$`, and what follows without one belongs to it. */
function toCommands(language: string, lines: readonly string[]): string[] {
  if (language !== 'sh') return [...lines];
  return lines
    .join('\n')
    .split(/^\$ /mu)
    .slice(1)
    .map((command) => command.trimEnd());
}

/** A page of the documents whose commands a test takes one after the other, so that none is left out unseen. */
export class CommandGuide {
  private readonly blocks: IGuideBlock[];

  /** @param page - the page, below `docs/cli`. */
  constructor(page: string) {
    this.blocks = readBlocks(readFileSync(join(repositoryRoot, 'docs/cli', page), 'utf8'));
  }

  /** Takes the next block under a heading. @throws Error when there is none. */
  take(heading: string, language = 'sh'): string[] {
    const place = this.blocks.findIndex(
      (block) => block.heading === heading && block.language === language,
    );
    const [block] = place === -1 ? [] : this.blocks.splice(place, 1);
    if (block === undefined) throw new Error(`The guide has no ${language} under "${heading}".`);
    return block.commands;
  }

  /** The blocks that nobody took. */
  get rest(): readonly IGuideBlock[] {
    return this.blocks;
  }
}

/**
 * Puts what belongs to one's own page into commands of the guide, as a reader does.
 *
 * @param commands - the commands.
 * @param values - what the guide says, and what it is here.
 * @throws Error when the guide no longer says it.
 */
export function fillIn(
  commands: readonly string[],
  values: Readonly<Record<string, string>>,
): string[] {
  let text = commands.join('\0');
  for (const [said, value] of Object.entries(values)) {
    if (!text.includes(said)) throw new Error(`The guide no longer says ${said}.`);
    text = text.replaceAll(said, value);
  }
  return text.split('\0');
}

/**
 * A terminal on a laptop. `npx @stainlex/cli` and `stainlex` run the built command line, so that the version of this branch is
 * tried and nothing is downloaded.
 */
export class LaptopTerminal {
  private constructor(
    private readonly place: IProcessPlace,
    private readonly keep: (process: TestProcess) => TestProcess,
  ) {}

  /**
   * Opens one.
   *
   * @param folder - where the person is.
   * @param keep - ends each process with the test at the latest.
   */
  static async open(
    folder: string,
    keep: (process: TestProcess) => TestProcess,
  ): Promise<LaptopTerminal> {
    const programs = join(folder, 'programs');
    await mkdir(programs);
    const runner = join(programs, 'npx.mjs');
    await writeFile(
      runner,
      `if (process.argv[2] !== '@stainlex/cli') throw new Error('Not our package: ' + process.argv[2]);
process.argv.splice(2, 1);
await import(${JSON.stringify(pathToFileURL(cliPath).href)});
`,
    );
    for (const [name, script] of [
      ['npx', runner],
      ['stainlex', cliPath],
    ] as const) {
      const [node, path] = [process.execPath, script].map((one) => one.replaceAll('\\', '/'));
      const shell = `#!/bin/sh\nexec '${node ?? ''}' '${path ?? ''}' "$@"\n`;
      await writeFile(join(programs, name), shell, { mode: 0o755 });
      await writeFile(join(programs, `${name}.cmd`), `@"${process.execPath}" "${script}" %*\r\n`);
    }
    const { PATH = '' } = describeEnvironment({ folder, environment: {} });
    const environment = { PATH: `${programs}${delimiter}${PATH}` };
    return new LaptopTerminal({ folder, environment }, keep);
  }

  /** Types commands into bash, which stops at the first that fails. @returns what they wrote. */
  async typeInBash(commands: readonly string[]): Promise<string> {
    const script = join(this.place.folder, 'typed.sh');
    await writeFile(script, `set -eu\n${commands.join('\n')}\n`);
    return this.type('bash', [script.replaceAll('\\', '/')]);
  }

  /** Types commands into Windows PowerShell, where each must be on one line. @returns what they wrote. */
  async typeInPowerShell(commands: readonly string[]): Promise<string> {
    const script = join(this.place.folder, 'typed.ps1');
    const lines = commands.flatMap((command) => [command, 'if ($LASTEXITCODE) { exit 1 }']);
    await writeFile(script, `$ErrorActionPreference = 'Stop'\r\n${lines.join('\r\n')}\r\n`);
    return this.type('powershell', [
      ...['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    ]);
  }

  private async type(shell: string, args: readonly string[]): Promise<string> {
    const { exitCode, stderr, stdout } = await this.keep(new TestProcess(shell, args, this.place))
      .ended;
    if (exitCode !== 0)
      throw new Error(`${shell} ended with ${String(exitCode)}: ${stdout}${stderr}`);
    return stdout;
  }
}
