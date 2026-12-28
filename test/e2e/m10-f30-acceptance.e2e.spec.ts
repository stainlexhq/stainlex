import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  createConformanceModule,
  type IScriptedResponse,
  type IScriptedServerHandle,
  ScriptedAction,
} from '../../packages/conformance/src/index.js';
import { EnvService } from '../../packages/core/src/index.js';
import { createSourcePositionsModule } from '../../packages/source-positions/src/index.js';
import { GoSurface } from '../../packages/targets/go/src/enums/go-surface.enum.js';
import { requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import { repositoryRoot, resolveSuiteScratchRoot } from './e2e-support.js';
import type { ICliProjectSource } from './interfaces/i-cli-fixture.js';
import {
  buildCliProject,
  cliBuildTimeoutMs,
  compileWrittenCli,
  stageCliProject,
} from './m10-cli-support.js';

/**
 * F30's acceptance criteria 1 to 5 (M10 task 827), on the CLI `stainlex build` writes and checks from
 * `test/fixtures/cli-acceptance`, on both Go surfaces. Each case types the criterion's own command against the
 * conformance package's scripted server, which records what arrives. Offline, from the seeded Go module cache.
 *
 * The v1 Go SDK has no multipart upload, so a v1 CLI is built with `--skip-unsupported` and cannot meet criterion 3;
 * its case then says what the user gets instead.
 */

const scratchRoot = resolveSuiteScratchRoot('m10-f30-acceptance');
const fixture: ICliProjectSource = {
  directory: join(repositoryRoot, 'test/fixtures/cli-acceptance'),
  specFileName: 'openapi.yml',
  goTarget: { package_name: 'acme', production_repo: 'acme/acme-go' },
  adaptConfig: (): void => undefined,
};
const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  {
    run: () => Promise.reject(new Error('this spec runs no driver')),
  },
);

/** The bytes of a file that is no text, so a wrong encoding shows. */
const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);

/** How one command ended. */
interface ICommandRun {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** A JSON answer. */
const respond = (body: IScriptedResponse['body'], status = 200): IScriptedResponse => ({
  action: ScriptedAction.respond,
  status,
  body,
});

describe.each([GoSurface.v1, GoSurface.v2])(
  'the acceptance criteria of F30, on Go %s',
  (surface) => {
    const directory = join(scratchRoot, surface);
    let binary: string;
    let server: IScriptedServerHandle | null = null;

    /** Builds the CLI as a user does, and compiles it. */
    async function build(projectDirectory: string): Promise<string> {
      stageCliProject(fixture, surface, projectDirectory);
      const { outcome, result } = await buildCliProject(projectDirectory, [
        '--skip-tests',
        ...(surface === GoSurface.v1 ? ['--skip-unsupported'] : []),
      ]);
      expect(outcome.exitCode, outcome.stdout).toBe(0);
      expect(result.writtenTargets.map(({ target }) => target)).toEqual(['go', 'cli']);
      return compileWrittenCli(projectDirectory);
    }

    beforeAll(async () => {
      requireGoModuleCache(repositoryRoot);
      rmSync(directory, { recursive: true, force: true });
      binary = await build(directory);
    }, cliBuildTimeoutMs);

    afterEach(async () => {
      await server?.stop();
      server = null;
    });

    afterAll(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    /** Starts the API with the answers of one endpoint. */
    async function serve(
      method: string,
      path: string,
      responses: IScriptedResponse[],
    ): Promise<IScriptedServerHandle> {
      server = await scriptedServer.start([{ method, path, responses }]);
      return server;
    }

    /** Runs a command in the project's folder, with nothing piped by default. */
    function run(args: readonly string[], input = '', program = binary): Promise<ICommandRun> {
      return new Promise((resolve, reject) => {
        const child = spawn(program, args, {
          cwd: directory,
          env: {
            ...new EnvService().resolveProcessEnvironment(),
            ACME_API_KEY: 'key',
            ...(server === null ? {} : { ACME_BASE_URL: server.origin }),
          },
        });
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8').on('data', (text: string) => (stdout += text));
        child.stderr.setEncoding('utf8').on('data', (text: string) => (stderr += text));
        child.once('error', reject);
        child.once('close', (exitCode) => {
          resolve({ exitCode, stdout, stderr });
        });
        // A command that exits before reading its input is not a failure of this write.
        child.stdin.on('error', () => undefined);
        child.stdin.end(input);
      });
    }

    it('f30-acceptance-1: prints one JSON object per line across three pages', async () => {
      const api = await serve('GET', '/accounts', [
        respond({ data: [{ id: 'a1' }, { id: 'a2' }], next_cursor: 'c1' }),
        respond({ data: [{ id: 'a3' }], next_cursor: 'c2' }),
        respond({ data: [{ id: 'a4' }] }),
      ]);

      const list = await run(['accounts', 'list', '--format', 'jsonl']);

      expect(list).toEqual({
        exitCode: 0,
        stdout: '{"id":"a1"}\n{"id":"a2"}\n{"id":"a3"}\n{"id":"a4"}\n',
        stderr: '',
      });
      expect(api.listRecordedRequests().map(({ rawQuery }) => rawQuery)).toEqual([
        '',
        'after=c1',
        'after=c2',
      ]);
    });

    it('f30-acceptance-2: sends the piped body', async () => {
      const api = await serve('POST', '/accounts', [respond({ id: 'a1', name: 'Jane' })]);

      const create = await run(['accounts', 'create'], '{"name":"Jane"}\n');

      expect(create).toMatchObject({ exitCode: 0, stderr: '' });
      expect(JSON.parse(create.stdout)).toEqual({ id: 'a1', name: 'Jane' });
      const [request] = api.listRecordedRequests();
      expect(request?.body).toBe('{"name":"Jane"}');
      expect(request?.headers).toMatchObject({
        'content-type': 'application/json',
        authorization: 'Bearer key',
      });
    });

    it.runIf(surface === GoSurface.v1)(
      'f30-acceptance-3 is not met: the CLI has no upload command, as the v1 Go SDK has no upload',
      async () => {
        const upload = await run(['files', 'create', '--file', '@./a.png']);

        expect(upload.exitCode).toBe(3);
        expect(upload.stderr).toContain('unknown command "files"');
      },
    );

    it.runIf(surface === GoSurface.v2)(
      'f30-acceptance-3: uploads the file as multipart',
      async () => {
        const api = await serve('POST', '/files', [respond({ id: 'f1' })]);
        writeFileSync(join(directory, 'a.png'), image);

        const upload = await run(['files', 'create', '--file', '@./a.png']);

        expect(upload).toMatchObject({ exitCode: 0, stderr: '' });
        const [request] = api.listRecordedRequests();
        expect(request?.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/u);
        expect(request?.parts).toEqual([
          expect.objectContaining({
            name: 'file',
            filename: 'a.png',
            sha256: createHash('sha256').update(image).digest('hex'),
          }),
        ]);
      },
    );

    it('f30-acceptance-4: has no command for a method with cli.enabled: false', async () => {
      const help = await run(['accounts', '--help']);
      const hidden = await run(['accounts', 'delete', 'a1']);

      expect(help.stdout).toMatch(/^ +retrieve /mu);
      expect(help.stdout).not.toMatch(/delete|Closes an account/u);
      expect(hidden.exitCode).toBe(3);
      expect(hidden.stderr).toContain('unknown command "delete"');
      // The Go SDK keeps the method: only the CLI leaves it out.
      expect(readFileSync(join(directory, 'out/go/account.go'), 'utf8')).toContain(') Delete(');
    });

    it(
      'f30-acceptance-5: generates the same completion scripts and man page in two runs',
      async () => {
        const againDirectory = join(directory, 'again');
        const programs = [binary, await build(againDirectory)];
        const outputs = await Promise.all(
          programs.map(async (program, index) => {
            const scripts = await Promise.all(
              ['bash', 'zsh', 'fish', 'pwsh'].map(
                async (shell) => (await run(['@completion', shell], '', program)).stdout,
              ),
            );
            const manDirectory = join(directory, `man-${String(index)}`);
            const pages = await run(
              ['@manpages', '--text', '--gzip', '-o', manDirectory],
              '',
              program,
            );
            expect(pages).toMatchObject({ exitCode: 0, stderr: '' });
            return {
              scripts,
              page: readFileSync(join(manDirectory, 'man1/acme-cli.1'), 'utf8'),
              compressed: readFileSync(join(manDirectory, 'man1/acme-cli.1.gz')).toString('hex'),
            };
          }),
        );

        const [first, second] = outputs;
        expect(second).toEqual(first);
        for (const script of first?.scripts ?? []) {
          expect(script).toMatch(/acme-cli'? __complete/u);
        }
        expect(first?.page).toContain('accounts');
        expect(first?.page).not.toContain('Closes an account');
      },
      cliBuildTimeoutMs,
    );

    it('prints method, URL and status for an API error', async () => {
      const api = await serve('GET', '/accounts/a9', [
        respond({ error: { message: 'no such account' } }, 404),
      ]);

      const missing = await run(['accounts', 'retrieve', 'a9']);

      expect(missing).toMatchObject({ exitCode: 1, stdout: '' });
      expect(missing.stderr).toContain(`GET "${api.origin}/accounts/a9": 404 Not Found\n`);
      expect(missing.stderr).toContain('no such account');
    });
  },
);
