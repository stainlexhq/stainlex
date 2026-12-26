import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { type DomainException, DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { docsTarget } from '@stainlex/target-docs';

import {
  astroDevArguments,
  astroDevEnvironment,
  astroScriptPath,
} from '../constants/docs-dev-server.constant.js';
import { DocsServerStoppedException } from '../exceptions/docs-server-stopped.exception.js';
import { DocsSiteNotInstalledException } from '../exceptions/docs-site-not-installed.exception.js';
import { DocsTargetMissingException } from '../exceptions/docs-target-missing.exception.js';
import { TargetSelectionInvalidException } from '../exceptions/target-selection-invalid.exception.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IDocsServeListener } from '../interfaces/i-docs-serve-listener.js';
import type { IDocsServeParts } from '../interfaces/i-docs-serve-parts.js';
import type { IDocsServeSession } from '../interfaces/i-docs-serve-session.js';
import type { ILintWithInputs } from '../interfaces/i-lint-with-inputs.js';

/** What `stainlex docs` says while the docs target is a preview (ruling R61). */
const previewNote: IDiagnostic = {
  code: 'Config/NotYetHonoured',
  severity: DiagnosticSeverity.note,
  message:
    'The docs target is a preview: `stainlex docs` writes and serves the site, and `stainlex build` leaves it out for now.',
  location: { spec: null, config: null, surface: null },
  target: docsTarget,
  fix: null,
};

/**
 * Runs `stainlex docs` (M20 task 1555, D226): writes the docs site, serves it with Astro's dev server, and
 * writes it again after every change to the config or the spec, until it is stopped.
 *
 * @remarks
 * - Only the docs target is built, and the site is not checked: the dev server shows what is wrong with it.
 * - A rebuild writes only `src/stainlex/`. The dev server reloads that, and the user's guides, by itself.
 * - The server is the site's own Astro, started with Node and no package manager, so there is one process
 *   to stop. A custom `dev` script is therefore not used.
 * - A build with Errors writes nothing: the server keeps the last good site, or is started once a build
 *   succeeds. A usage error of the first build, such as a missing output path, ends the run.
 */
export class DocsServeService {
  /**
   * @param parts - the build, the watch and the process launcher.
   */
  constructor(private readonly parts: IDocsServeParts) {}

  /**
   * Serves the docs site until the signal is aborted.
   *
   * @param request - the config and spec to build from.
   * @param listener - hears each build, each fault and the server's output.
   * @param signal - ends the run.
   * @returns once the dev server and its children have ended.
   * @throws DocsTargetMissingException when the config has no docs target.
   * @throws DocsSiteNotInstalledException when the site's packages are not installed.
   * @throws DocsServerStoppedException when the dev server ends by itself.
   * @throws DomainException for any other deliberate failure of the first build.
   */
  async serve(
    request: IBuildRequest,
    listener: IDocsServeListener,
    signal: AbortSignal,
  ): Promise<void> {
    const failure = new AbortController();
    const session: IDocsServeSession = {
      listener,
      failure,
      signal: AbortSignal.any([signal, failure.signal]),
      sitePath: '',
      hasBuilt: false,
      server: null,
    };
    const watch = this.parts.createWatch((buildRequest) => this.build(buildRequest, session));
    try {
      await watch.watch(
        this.toDocsRequest(request),
        (outcome) => {
          this.handleOutcome(outcome, session);
        },
        (error) => {
          listener.onFault(error);
        },
        session.signal,
      );
    } finally {
      await session.server?.stop();
    }
    failure.signal.throwIfAborted();
  }

  /** Builds the site, and keeps its absolute path, which the outcome gives from the workspace root. */
  private async build(
    request: IBuildRequest,
    session: IDocsServeSession,
  ): Promise<ILintWithInputs> {
    const run = await this.parts.build(request);
    const written = run.outcome.writtenTargets.find(({ target }) => target === docsTarget);
    if (written !== undefined) {
      session.sitePath = resolve(run.rootDirectory, written.outputPath);
    }
    return run;
  }

  /** Reports one build, and starts the server after the first one that wrote the site. */
  private handleOutcome(outcome: IBuildOutcome, session: IDocsServeSession): void {
    const isFirst = !session.hasBuilt;
    session.hasBuilt = true;
    if (isFirst && outcome.error !== null) {
      session.failure.abort(this.toFirstBuildFailure(outcome.error));
      return;
    }
    const notes = isFirst && this.parts.isPreview ? [previewNote] : [];
    session.listener.onBuild({ ...outcome, diagnostics: [...notes, ...outcome.diagnostics] });
    if (session.server === null && !session.signal.aborted && outcome.writtenTargets.length > 0) {
      this.startServer(session);
    }
  }

  /** Narrows a request to the docs target, written in its own folder and not checked. */
  private toDocsRequest(request: IBuildRequest): IBuildRequest {
    return {
      ...request,
      selectedTargets: [docsTarget],
      isProjectCheckSkipped: true,
      isIntegrating: false,
    };
  }

  /** Turns the refusal of `selectedTargets` into one that says what to add; keeps any other failure. */
  private toFirstBuildFailure(error: DomainException): DomainException {
    return error instanceof TargetSelectionInvalidException
      ? new DocsTargetMissingException(error.reason)
      : error;
  }

  /** Starts the dev server, or ends the run when Astro is not installed. */
  private startServer(session: IDocsServeSession): void {
    const { sitePath, listener, failure, signal } = session;
    const astroScript = this.findAstro(sitePath);
    if (astroScript === null) {
      void this.parts.explainMissingAstro(sitePath).then((advice) => {
        failure.abort(new DocsSiteNotInstalledException(sitePath, advice));
      });
      return;
    }
    const server = this.parts.processLauncher.launch({
      command: process.execPath,
      args: [astroScript, ...astroDevArguments],
      cwd: sitePath,
      environment: astroDevEnvironment,
    });
    session.server = server;
    server.onOutput((text) => {
      listener.onServerOutput(text);
    });
    void server.exited.then(() => {
      if (!signal.aborted) {
        failure.abort(new DocsServerStoppedException());
      }
    });
  }

  /**
   * Finds the Astro installed for the site: in its own `node_modules/`, or in that of a folder above it, as
   * in a workspace. `NODE_PATH` and the global folders are not searched, as Node's own lookup would: pnpm's
   * launcher puts stainlex's packages there.
   */
  private findAstro(sitePath: string): string | null {
    const candidate = join(sitePath, 'node_modules', ...astroScriptPath.split('/'));
    if (existsSync(candidate)) {
      return candidate;
    }
    const parentPath = dirname(sitePath);
    return parentPath === sitePath ? null : this.findAstro(parentPath);
  }
}
