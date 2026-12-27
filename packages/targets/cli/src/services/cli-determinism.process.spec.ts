import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GoSurface } from '@stainlex/target-go/naming';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { buildCommandsModel, compileCli, type ICompiledCli } from '../../test/commands-cli.js';

/** The shells the CLI has a completion script for. */
const shells = ['bash', 'zsh', 'fish', 'pwsh'];

/**
 * What a release packages beside the binary, which must not change between two builds (F30 acceptance 5). The
 * CLI is the `cli-commands` fixture's, which has a command of every kind.
 */
describe('the man page and the completion scripts (M10 task 813)', () => {
  const builds: ICompiledCli[] = [];

  beforeAll(async () => {
    // Each build writes the CLI anew, in a folder of its own.
    for (let build = 0; build < 2; build += 1) {
      builds.push(await compileCli(await buildCommandsModel(GoSurface.v2)));
    }
  }, 2 * goColdBuildTimeoutMs);

  afterAll(() => {
    builds.forEach((cli) => cli.remove());
  });

  /** Everything one build writes for the release, by name, as base64 so a difference in any byte shows. */
  async function listReleaseFiles(cli: ICompiledCli): Promise<Record<string, string>> {
    const files: Record<string, string> = {};
    for (const shell of shells) {
      const { exitCode, stderr, stdout } = await cli.run(['@completion', shell]);
      expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: '' });
      files[shell] = Buffer.from(stdout).toString('base64');
    }
    const directory = join(cli.directory, 'release');
    const { exitCode } = await cli.run(['@manpages', '-o', directory, '--text', '--gzip']);
    expect(exitCode).toBe(0);
    for (const name of readdirSync(join(directory, 'man1')).sort()) {
      files[name] = readFileSync(join(directory, 'man1', name)).toString('base64');
    }
    return files;
  }

  it('writes byte-identical man pages and completions twice', async () => {
    const [first, second] = builds;
    if (first === undefined || second === undefined) {
      throw new Error('the CLI was not built twice');
    }
    const files = await listReleaseFiles(first);

    expect(Object.keys(files)).toHaveLength(shells.length + 2);
    expect(Object.values(files)).not.toContain('');
    expect(await listReleaseFiles(second)).toEqual(files);
    // The same program again, at a later time.
    expect(await listReleaseFiles(first)).toEqual(files);
  });

  it('holds no date and no path of the build', async () => {
    const [cli] = builds;
    const files = cli === undefined ? {} : await listReleaseFiles(cli);

    for (const text of Object.values(files).map((file) => Buffer.from(file, 'base64').toString())) {
      expect(text).not.toContain(String(new Date().getFullYear()));
      expect(text).not.toContain('stainlex-cli-commands-');
    }
  });
});
