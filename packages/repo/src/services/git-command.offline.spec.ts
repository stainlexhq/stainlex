import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
} from '@stainlex/writer-kit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { commitFiles, createRepository, git, gitExecutable } from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';

/** A runner that keeps the event loop free, so the recorder in this process can answer git. */
class AsyncRunner implements IProcessRunner {
  readonly requests: IChildProcessRequest[] = [];

  /**
   * @param isOffline - whether the run may not use the network.
   */
  constructor(readonly isOffline: boolean) {}

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    const child = spawn(request.command, [...request.args], {
      cwd: request.cwd,
      env: { ...request.environment },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    return new Promise((resolve) => {
      child.once('close', (exitCode, signal) => {
        resolve({
          exitCode,
          signal,
          timedOut: false,
          spawnError: null,
          stdout,
          stderr,
          output: stdout + stderr,
          outputHead: stdout + stderr,
          outputChars: stdout.length + stderr.length,
          isOutputCut: false,
        });
      });
    });
  }
}

/** Offline git in a partial clone whose `origin` is a recorder on 127.0.0.1 (M11 lane C, finding I-1). */
describe('git commands of an offline run', { timeout: 60_000 }, () => {
  let root: string;
  let clone: string;
  let sourceUrl: string;
  let recorder: Server;
  const requests: string[] = [];

  beforeEach(async () => {
    requests.length = 0;
    root = mkdtempSync(join(tmpdir(), 'stainlex-offline-git-'));
    const source = createRepository(root, 'source', 'main', [['f.txt', 'one\n']]);
    commitFiles(source, [['f.txt', 'two\n']], 'second');
    git(source, ['config', 'uploadpack.allowFilter', 'true']);
    sourceUrl = pathToFileURL(source).href;
    clone = join(root, 'clone');
    git(root, ['clone', '--quiet', '--filter=blob:none', sourceUrl, clone]);
    recorder = createServer((request, response) => {
      requests.push(request.url ?? '');
      response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => recorder.listen(0, '127.0.0.1', resolve));
    const address = recorder.address();
    if (address === null || typeof address === 'string') {
      throw new Error('the recorder has no port');
    }
    git(clone, [
      'remote',
      'set-url',
      'origin',
      `http://127.0.0.1:${String(address.port)}/origin.git`,
    ]);
  });

  afterEach(async () => {
    recorder.closeAllConnections();
    await new Promise<void>((resolve) => recorder.close(() => resolve()));
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  function archive(runner: IProcessRunner): Promise<void> {
    return new GitRepositoryService(runner, gitExecutable).archiveRevision(
      clone,
      'HEAD~1',
      join(root, 'tree'),
    );
  }

  it('records the lazy fetch of an online run (the positive control)', async () => {
    await expect(archive(new AsyncRunner(false))).rejects.toThrow('git ');

    expect(requests).toContain('/origin.git/info/refs?service=git-upload-pack');
  });

  it('fetches nothing and says how to complete the clone', async () => {
    const runner = new AsyncRunner(true);

    await expect(archive(runner)).rejects.toMatchObject({
      code: 'partialCloneOffline',
      exitCode: 1,
      message: expect.stringContaining('git fetch --refetch --no-filter') as string,
    });

    expect(requests).toEqual([]);
    expect(runner.requests.map(({ environment }) => environment.GIT_ALLOW_PROTOCOL)).toEqual(
      runner.requests.map(() => 'none'),
    );
  });

  it('never answers that a file is absent when its tree was not downloaded', async () => {
    const treeless = join(root, 'treeless');
    git(root, ['clone', '--quiet', '--no-checkout', '--filter=tree:0', sourceUrl, treeless]);
    const service = new GitRepositoryService(new AsyncRunner(true), gitExecutable);

    await expect(service.history.readFileAt(treeless, 'HEAD~1', 'f.txt')).rejects.toMatchObject({
      code: 'partialCloneOffline',
    });
  });

  it('reads the revision offline once that command has completed the clone', async () => {
    git(clone, ['remote', 'set-url', 'origin', sourceUrl]);
    git(clone, ['fetch', '--quiet', '--refetch', '--no-filter']);

    await expect(archive(new AsyncRunner(true))).resolves.toBeUndefined();
  });

  it('still lets an offline run fetch when the command itself asks for a remote', async () => {
    const service = new GitRepositoryService(new AsyncRunner(true), gitExecutable);

    await expect(service.fetch(clone, 'origin')).rejects.toThrow('git fetch origin failed');

    expect(requests).not.toEqual([]);
  });
});
