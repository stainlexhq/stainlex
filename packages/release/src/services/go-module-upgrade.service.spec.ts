import {
  type IChildProcessOutcome,
  type IProcessRunner,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { GoModuleUpgradeService } from './go-module-upgrade.service.js';

const requirement = { path: 'example.test/acme/acme-go', version: 'v1.3.0' };

/** What one Go command answers. */
function answer(
  exitCode: number | null,
  output = '',
  spawnError: string | null = null,
): IChildProcessOutcome {
  return {
    exitCode,
    signal: null,
    timedOut: false,
    spawnError,
    stdout: '',
    stderr: output,
    output,
    outputHead: output,
    outputChars: output.length,
    isOutputCut: false,
  };
}

/** Runs the upgrade with a Go that gives the answers in turn, the last one for good. */
async function upgrade(answers: readonly IChildProcessOutcome[]): Promise<{
  commands: string[];
  error: unknown;
  waits: number[];
}> {
  const commands: string[] = [];
  const waits: number[] = [];
  const runner: IProcessRunner = {
    run: ({ args, command }): Promise<IChildProcessOutcome> => {
      commands.push([command, ...args].join(' '));
      const next = answers[Math.min(commands.length, answers.length) - 1];
      return Promise.resolve(next ?? answer(0));
    },
  };
  const service = new GoModuleUpgradeService(
    { resolve: (kind): string => (kind === ToolchainKind.go ? 'go' : 'other') },
    runner,
    { now: (): Date => new Date(waits.reduce((total, wait) => total + wait, 0)) },
    {
      wait: (milliseconds): Promise<void> => {
        waits.push(milliseconds);
        return Promise.resolve();
      },
      report: (): void => undefined,
    },
  );
  const error: unknown = await service.upgrade('cli', requirement).then(
    () => null,
    (failure: unknown) => failure,
  );
  return { commands, error, waits };
}

describe('GoModuleUpgradeService (F38, M10 release review I1 and I4)', () => {
  it('sets the version, tidies the module and builds it as a release does', async () => {
    const { commands, error, waits } = await upgrade([answer(0)]);

    expect(error).toBeNull();
    expect(waits).toEqual([]);
    expect(commands).toEqual([
      'go mod download example.test/acme/acme-go@v1.3.0',
      'go mod edit -require=example.test/acme/acme-go@v1.3.0',
      'go mod tidy',
      'go build -mod=readonly ./...',
    ]);
  });

  it("repeats what Go says of a module that does not build, without Go's progress lines", async () => {
    const { error } = await upgrade([
      answer(0),
      answer(0),
      answer(0),
      answer(1, 'go: downloading example.test/x v1.0.0\n# cli\r\nmain.go:3: undefined: sdk.Gone\n'),
    ]);

    expect(String(error)).toContain(
      "'go build -mod=readonly ./...' says: # cli; main.go:3: undefined: sdk.Gone.",
    );
  });

  it('does not wait for a Go that cannot start', async () => {
    const { commands, error, waits } = await upgrade([answer(null, '', 'spawn go ENOENT')]);

    expect(waits).toEqual([]);
    expect(commands).toHaveLength(1);
    expect(String(error)).toContain('spawn go ENOENT');
  });
});
