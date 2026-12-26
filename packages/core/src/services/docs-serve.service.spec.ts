import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { DomainException } from '@stainlex/diagnostics';
import type { ILaunchedProcess, ILaunchRequest } from '@stainlex/mock-server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DocsSiteNotInstalledException } from '../exceptions/docs-site-not-installed.exception.js';
import { DocsServerStoppedException } from '../exceptions/docs-server-stopped.exception.js';
import { MissingOutputPathException } from '../exceptions/missing-output-path.exception.js';
import { TargetSelectionInvalidException } from '../exceptions/target-selection-invalid.exception.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IFileWatcher } from '../ports/file-watcher.port.js';
import type { IFileWatchHandle } from '../interfaces/i-file-watch-handle.js';
import type { ILintWithInputs } from '../interfaces/i-lint-with-inputs.js';
import { DocsServeService } from './docs-serve.service.js';
import { LintWatchService } from './lint-watch.service.js';

const buildRequest = { startDirectory: 'unused', isIntegrating: false } as IBuildRequest;

/** `stainlex docs` (M20 task 1555) with a faked build, watcher and process launcher. */
describe('DocsServeService', () => {
  let root = '';
  let builds: IBuildRequest[] = [];
  let launched: ILaunchRequest[] = [];
  let stopCount = 0;
  let endServer: () => void = () => undefined;
  let changeSpec: () => void = () => undefined;
  let reported: IBuildOutcome[] = [];
  let controller = new AbortController();

  /** What each build gives, in order; the last one repeats. */
  let outcomes: IBuildOutcome[] = [];

  const written = { writtenTargets: [{ target: 'docs', outputPath: 'my docs' }] };

  function outcomeWith(changed: object): IBuildOutcome {
    return {
      diagnostics: [],
      writtenTargets: [],
      failedTargets: [],
      isFailing: false,
      error: null,
      ...changed,
    };
  }

  function createService(isPreview = false): DocsServeService {
    const fileWatcher: IFileWatcher = {
      watch: (_paths, onChange): IFileWatchHandle => {
        changeSpec = onChange;
        return { close: () => undefined };
      },
    };
    return new DocsServeService({
      isPreview,
      explainMissingAstro: (sitePath) => Promise.resolve(`List ${sitePath} first.`),
      build: (request): Promise<ILintWithInputs> => {
        builds.push(request);
        const outcome = outcomes[Math.min(builds.length, outcomes.length) - 1] ?? outcomeWith({});
        return Promise.resolve({
          outcome,
          inputPaths: ['openapi.yml'],
          areInputPathsComplete: true,
          rootDirectory: root,
          configPath: null,
        });
      },
      createWatch: (lint) =>
        new LintWatchService({
          lint,
          listCandidatePaths: () => ['openapi.yml'],
          fileWatcher,
          debounceMs: 1,
        }),
      processLauncher: {
        launch: (request): ILaunchedProcess => {
          launched.push(request);
          let hasEnded = false;
          const exited = new Promise<void>((resolve) => {
            endServer = (): void => {
              hasEnded = true;
              resolve();
            };
          });
          return {
            exited,
            hasExited: (): boolean => hasEnded,
            onOutput: (listener): void => {
              listener('Local http://localhost:4321/\n');
            },
            stop: (): Promise<void> => {
              stopCount += 1;
              endServer();
              return Promise.resolve();
            },
          };
        },
      },
    });
  }

  /** Serves, and calls back after each reported build. */
  function serve(service: DocsServeService, onBuild: (count: number) => void): Promise<string> {
    let output = '';
    return service
      .serve(
        buildRequest,
        {
          onBuild: (outcome) => {
            reported.push(outcome);
            // After the service has handled the build.
            setImmediate(() => {
              onBuild(reported.length);
            });
          },
          onFault: (error) => {
            throw error;
          },
          onServerOutput: (text) => {
            output += text;
          },
        },
        controller.signal,
      )
      .then(() => output);
  }

  function installAstro(directory: string): string {
    const script = join(directory, 'node_modules/astro/bin/astro.mjs');
    mkdirSync(dirname(script), { recursive: true });
    writeFileSync(script, '');
    return script;
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex docs serve '));
    mkdirSync(join(root, 'my docs'));
    builds = [];
    launched = [];
    reported = [];
    stopCount = 0;
    outcomes = [outcomeWith(written)];
    controller = new AbortController();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('builds the docs target alone, unchecked, and serves the site on this machine only', async () => {
    const script = installAstro(join(root, 'my docs'));

    const output = await serve(createService(), () => {
      controller.abort();
    });

    expect(builds).toEqual([
      expect.objectContaining({ selectedTargets: ['docs'], isProjectCheckSkipped: true }),
    ]);
    expect(launched).toEqual([
      {
        command: process.execPath,
        args: [script, 'dev', '--host', 'localhost', '--ignore-lock'],
        cwd: join(root, 'my docs'),
        environment: { ASTRO_TELEMETRY_DISABLED: '1' },
      },
    ]);
    expect(output).toContain('http://localhost:4321/');
    expect(stopCount).toBe(1);
  });

  it('finds Astro in the folder of a workspace the site is in', async () => {
    const script = installAstro(root);

    await serve(createService(), () => {
      controller.abort();
    });

    expect(launched[0]?.args[0]).toBe(script);
  });

  it('builds again on a spec change, with the one server', async () => {
    installAstro(root);

    await serve(createService(), (count) => {
      if (count === 3) {
        controller.abort();
      } else {
        changeSpec();
      }
    });

    expect(builds).toHaveLength(3);
    expect(launched).toHaveLength(1);
    expect(stopCount).toBe(1);
  });

  it('starts the server once a build succeeds, when the first one has Errors', async () => {
    installAstro(root);
    outcomes = [outcomeWith({ isFailing: true }), outcomeWith(written)];

    await serve(createService(), (count) => {
      if (count === 1) {
        expect(launched).toEqual([]);
        changeSpec();
      } else {
        controller.abort();
      }
    });

    expect(launched).toHaveLength(1);
  });

  it('says that the target is a preview, once', async () => {
    installAstro(root);

    await serve(createService(true), (count) => {
      if (count === 2) {
        controller.abort();
      } else {
        changeSpec();
      }
    });

    expect(reported.map(({ diagnostics }) => diagnostics.map(({ severity }) => severity))).toEqual([
      ['note'],
      [],
    ]);
    expect(reported[0]?.diagnostics[0]?.message).toContain('`stainlex build` leaves it out');
  });

  async function failureOf(error: DomainException | null): Promise<DomainException> {
    outcomes = [error === null ? outcomeWith(written) : outcomeWith({ error, isFailing: true })];
    return serve(createService(), () => undefined).then(
      () => {
        throw new Error('it did not fail');
      },
      (reason: DomainException) => reason,
    );
  }

  it('exits 2 with the line to add when targets.docs is absent', async () => {
    const failure = await failureOf(
      new TargetSelectionInvalidException('docs', 'no targets.docs in the config', []),
    );

    expect(failure.exitCode).toBe(2);
    expect(failure.message).toBe(
      'There is no docs site to serve: no targets.docs in the config. Under `targets` in the config, have this line:\n  docs: {}\nIn .stainlex/workspace.json, have the folder the site is written to, for example {"targets":{"docs":{"output_path":"../docs"}}}, relative to that file. Then run `stainlex docs` again.',
    );
    expect(launched).toEqual([]);
  });

  it('ends with any other usage error of the first build as it is', async () => {
    const error = new MissingOutputPathException('docs');

    expect(await failureOf(error)).toBe(error);
  });

  it('says how to install the site when Astro is not there', async () => {
    const failure = await failureOf(null);

    expect(failure).toBeInstanceOf(DocsSiteNotInstalledException);
    expect(failure.message).toContain(
      `are not installed. List ${join(root, 'my docs')} first. In that folder run`,
    );
    expect(failure.message).toContain('`npm install`');
  });

  it('ends when the dev server does', async () => {
    installAstro(root);

    const failure = await serve(createService(), () => {
      endServer();
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(DocsServerStoppedException);
  });
});
