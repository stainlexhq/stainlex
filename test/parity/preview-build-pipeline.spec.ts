import { ChildProcessService, childProcessKillGraceMs, EnvService } from '@stainlex/core';
import type { IChildProcessOutcome, IChildProcessRequest } from '@stainlex/writer-kit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { offlineGoEnvironment } from './go-parity-run.js';
import { OfflineGoChildProcessService } from './preview-build-pipeline.js';

/** Builds a child process request for a command, with its own `GOFLAGS`. */
function buildRequest(command: string): IChildProcessRequest {
  return {
    command,
    args: ['vet', './...'],
    cwd: '.',
    environment: { GOFLAGS: '-mod=readonly' },
    timeoutMs: 1_000,
    outputLimitChars: 1_000,
    isEnvironmentIsolated: false,
  };
}

const finished: IChildProcessOutcome = {
  exitCode: 0,
  signal: null,
  timedOut: false,
  spawnError: null,
  stdout: '',
  stderr: '',
  output: '',
  outputHead: '',
  outputChars: 0,
  isOutputCut: false,
};

describe('OfflineGoChildProcessService (M7 task 635, M18 task 1351)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs a Go tool on the offline Go environment beneath the command's own variables", async () => {
    const run = vi.spyOn(ChildProcessService.prototype, 'run').mockResolvedValue(finished);
    const service = new OfflineGoChildProcessService(new EnvService(), childProcessKillGraceMs);

    for (const command of ['C:/Program Files/Go/bin/go.exe', '/usr/local/go/bin/go', 'gofmt']) {
      await service.run(buildRequest(command));
    }

    expect(run.mock.calls.map(([request]) => request.environment)).toEqual(
      Array.from({ length: 3 }, () => ({ ...offlineGoEnvironment, GOFLAGS: '-mod=readonly' })),
    );
  });

  it('runs any other command unchanged', async () => {
    const run = vi.spyOn(ChildProcessService.prototype, 'run').mockResolvedValue(finished);
    const service = new OfflineGoChildProcessService(new EnvService(), childProcessKillGraceMs);
    const request = buildRequest('node');

    await service.run(request);

    expect(run).toHaveBeenCalledWith(request);
  });
});
