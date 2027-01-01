import { existsSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

import {
  CheckCommandRunnerService,
  ChildProcessService,
  EnvService,
  ToolchainService,
} from '@stainlex/core';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import type {
  IIntegratedTreeCheck,
  IIntegratedTreeCheckOutcome,
  IIntegratedTreeCheckRequest,
} from '@stainlex/repo';
import { ModelNamingService } from '@stainlex/sdk-model';
import { TargetWriterRegistryService } from '@stainlex/writer-kit';
import ts from 'typescript';

import { buildAcmeSdkModel } from '../../packages/core/src/services/acme-model.spec-support.js';
import { IntegratedTreeCheckService } from '../../packages/core/src/services/integrated-tree-check.service.js';
import { createTargetModules } from '../../packages/core/src/target-build.wiring.js';

/** How long pyright or `go vet` may take on one tree. */
const checkTimeoutMs = 120_000;

/**
 * Makes the type check `build --integrate` vets merged picks with (`tsc --noEmit`, pyright, `go vet`),
 * bound to the acme SDK model, on the toolchains the environment names, offline.
 *
 * @returns the check, for a clone of any F37 language.
 */
export async function createF37TreeCheck(): Promise<IIntegratedTreeCheck> {
  const { writers } = createTargetModules(new ModelNamingService());
  const toolchain = new ToolchainService(new EnvService());
  const runner = new CheckCommandRunnerService(
    new TargetWriterRegistryService(writers),
    new ChildProcessService(new EnvService(), checkTimeoutMs),
    toolchain,
    checkTimeoutMs,
  );
  return new IntegratedTreeCheckService(writers, runner, toolchain, {
    ensurePyright: () => Promise.resolve(toolchain.resolvePinnedPyright() ?? ''),
  }).bindModel(await buildAcmeSdkModel(), true, new DiagnosticCollector(diagnosticCatalogue));
}

/** The compiler options every F37 tree is checked with: strict, no emit, no ambient type packages. */
const compilerOptions: ts.CompilerOptions = {
  noEmit: true,
  strict: true,
  types: [],
  lib: ['lib.es2020.d.ts'],
};

/**
 * The type check of the F37 scenarios on small TypeScript trees that are no acme SDK (M6b task 570-V):
 * every `.ts` file under a tree's `src`, compiled in process with the TypeScript compiler, offline
 * and deterministic.
 *
 * @remarks
 * It stands in for core's `IntegratedTreeCheckService`, which builds the TypeScript writer's
 * check-only configs from the run's SDK model, a model these scenarios do not have. The chain
 * judges what the check finds the same way: the merged tree first, then the generated tree alone
 * when the merged one fails. An acme build that does not compile under these options therefore
 * makes a failing merge inconclusive, never a review.
 */
export class F37TreeCheck implements IIntegratedTreeCheck {
  /** {@inheritDoc IIntegratedTreeCheck.check} */
  check(request: IIntegratedTreeCheckRequest): Promise<IIntegratedTreeCheckOutcome> {
    // A tree with no `src` (the empty first commit, a pick's parent) has no sources: it passes.
    const sourceDirectory = join(request.treeDirectory, 'src');
    const entries = existsSync(sourceDirectory)
      ? readdirSync(sourceDirectory, { withFileTypes: true, recursive: true })
      : [];
    const sources = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => join(entry.parentPath, entry.name))
      .sort();
    const program = ts.createProgram(sources, compilerOptions);
    const errors = ts.getPreEmitDiagnostics(program);
    const flaggedPaths = errors
      .map(({ file }) => (file === undefined ? '' : relative(request.treeDirectory, file.fileName)))
      .filter((path) => path !== '' && !path.startsWith('..') && !isAbsolute(path))
      .map((path) => path.replaceAll('\\', '/'));
    const errorLines = errors.flatMap(({ file, code, messageText }) => {
      const path = file === undefined ? '' : relative(request.treeDirectory, file.fileName);
      return path === '' || path.startsWith('..') || isAbsolute(path)
        ? []
        : [
            `${path.replaceAll('\\', '/')}: error TS${code}: ${ts.flattenDiagnosticMessageText(
              messageText,
              ' ',
            )}`,
          ];
    });
    return Promise.resolve({
      isPassed: errors.length === 0,
      command: 'tsc --noEmit --strict src/**/*.ts',
      outputExcerpt: errors
        .map(
          ({ code, messageText }) =>
            `TS${code}: ${ts.flattenDiagnosticMessageText(messageText, '\n')}`,
        )
        .join('\n'),
      flaggedPaths: [...new Set(flaggedPaths)].sort(),
      errors: [...new Set(errorLines.filter((line) => !line.includes(' error TS2307:')))].sort(),
      unresolvedModuleErrors: [
        ...new Set(errorLines.filter((line) => line.includes(' error TS2307:'))),
      ].sort(),
      isUnresolvedImportCascading: false,
      isCheckedAgainstDependency: false,
      treeModuleNames: [],
    });
  }
}
