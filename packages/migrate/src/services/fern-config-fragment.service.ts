import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IFernFragmentRequest } from '../interfaces/i-fern-fragment-request.js';
import type { IFernTarget } from '../interfaces/i-fern-target.js';
import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import { reportNoEquivalent } from './import-finding.js';

const typescriptTarget = 'typescript';
const pythonTarget = 'python';
const targetsKey = 'targets';
const fernDocsSource =
  'Fern generators.yml and sdk-config.yml (from-fern �2 "Maps directly", retrieved 2026-12-24)';

/**
 * Maps a Fern project to the config keys an import writes over the bootstrap guess (M19 task 1517,
 * from-fern �2 "Maps directly"): package names, repositories, the CLI binary name and Homebrew tap, `keep_files`,
 * the release reviewers and `openapi.transforms`.
 *
 * @remarks
 * A TypeScript package name is `package_name`; a Python one is `project_name`, because Fern's
 * `pypi` package name is the pip distribution name (the import name is stainlex's `package_name`,
 * which Fern does not name; `ImportTargetCompletionService` guesses it). A package name on any other target has no key and is `Import/NoEquivalent`.
 */
export class FernConfigFragmentService {
  /**
   * Builds the fragments.
   *
   * @param request - the project, the transforms and the ignore-file paths.
   * @param collector - receives `Import/NoEquivalent`.
   * @returns the fragments, in a stable order: targets, reviewers, transforms.
   */
  public toFragments(
    request: IFernFragmentRequest,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const { project, transforms, keepFilesByTarget } = request;
    return [
      ...project.targets.flatMap((target) =>
        this.toTargetFragments(
          target,
          keepFilesByTarget.get(target.target) ?? [],
          project.configFile,
          collector,
        ),
      ),
      ...(project.reviewers.length === 0
        ? []
        : [{ keyPath: ['codeflow', 'reviewers'], value: project.reviewers }]),
      ...(transforms.length === 0
        ? []
        : [{ keyPath: ['openapi', 'transforms'], value: transforms }]),
    ];
  }

  /** One target's package name, repository, binary name, Homebrew tap and `keep_files`. */
  private toTargetFragments(
    target: IFernTarget,
    keepFiles: readonly string[],
    configFile: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const at = (
      value: string | readonly string[] | null,
      ...keys: readonly string[]
    ): readonly IConfigFragment[] =>
      value === null || value.length === 0
        ? []
        : [{ keyPath: [targetsKey, target.target, ...keys], value }];
    const nameKey = target.target === typescriptTarget ? 'package_name' : 'project_name';
    const hasNameKey = target.target === typescriptTarget || target.target === pythonTarget;
    this.checkPackageName(target, hasNameKey, configFile, collector);
    return [
      ...at(hasNameKey ? target.packageName : null, nameKey),
      ...at(target.productionRepo, 'production_repo'),
      ...at(target.binaryName, 'binary_name'),
      ...at(target.homebrewTap, 'publish', 'homebrew', 'tap_repo'),
      ...at(keepFiles, 'keep_files'),
    ];
  }

  /** Reports a package name with no key. */
  private checkPackageName(
    target: IFernTarget,
    hasNameKey: boolean,
    configFile: string,
    collector: DiagnosticCollector,
  ): void {
    const site = { file: configFile, line: null };
    if (target.packageName !== null && !hasNameKey) {
      reportNoEquivalent(
        collector,
        {
          message: `The ${target.target} package name \`${target.packageName}\` has no stainlex key and is not imported`,
          fix: importStandardFixes.noEquivalent,
          reason: fernDocsSource,
        },
        site,
      );
    }
  }
}
