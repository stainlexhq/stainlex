import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IFernFragmentRequest } from '../interfaces/i-fern-fragment-request.js';
import type { IFernTarget } from '../interfaces/i-fern-target.js';
import type { ImportFindingService } from './import-finding.service.js';

const typescriptTarget = 'typescript';
const pythonTarget = 'python';
const targetsKey = 'targets';
const fernDocsSource =
  'Fern generators.yml and sdk-config.yml (from-fern �2 "Maps directly", retrieved 2026-12-24)';

/**
 * Maps a Fern project to the config keys an import writes over the bootstrap guess (M19 task 1517,
 * from-fern �2 "Maps directly"): package names, repositories, the CLI binary name, `keep_files`,
 * the release reviewers and `openapi.transforms`.
 *
 * @remarks
 * A TypeScript package name is `package_name`; a Python one is `project_name`, because Fern's
 * `pypi` package name is the pip distribution name (the import name is stainlex's `package_name`,
 * which Fern does not name). A Python target with no name is `Import/MissingValue`. A package name
 * on any other target has no key and is `Import/NoEquivalent`.
 */
export class FernConfigFragmentService {
  public constructor(private readonly findingService: ImportFindingService) {}

  /**
   * Builds the fragments.
   *
   * @param request - the project, the transforms and the ignore-file paths.
   * @param collector - receives `Import/MissingValue` and `Import/NoEquivalent`.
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

  private toTargetFragments(
    target: IFernTarget,
    keepFiles: readonly string[],
    configFile: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const at = (key: string, value: string | readonly string[]): IConfigFragment => ({
      keyPath: [targetsKey, target.target, key],
      value,
    });
    const nameKey = target.target === typescriptTarget ? 'package_name' : 'project_name';
    const hasNameKey = target.target === typescriptTarget || target.target === pythonTarget;
    this.checkPackageName(target, hasNameKey, configFile, collector);
    return [
      ...(hasNameKey && target.packageName !== null ? [at(nameKey, target.packageName)] : []),
      ...(target.productionRepo === null ? [] : [at('production_repo', target.productionRepo)]),
      ...(target.binaryName === null ? [] : [at('binary_name', target.binaryName)]),
      ...(keepFiles.length === 0 ? [] : [at('keep_files', keepFiles)]),
    ];
  }

  private checkPackageName(
    target: IFernTarget,
    hasNameKey: boolean,
    configFile: string,
    collector: DiagnosticCollector,
  ): void {
    const request = {
      file: configFile,
      line: null,
      specPointer: null,
      source: fernDocsSource,
      fix: null,
    };
    if (target.packageName !== null && !hasNameKey) {
      this.findingService.noEquivalent(
        {
          ...request,
          message: `The ${target.target} package name \`${target.packageName}\` has no stainlex key and is not imported`,
        },
        collector,
      );
    }
    if (target.packageName === null && target.target === pythonTarget) {
      this.findingService.missingValue(
        {
          ...request,
          message: 'The python target names no package, and the spec cannot supply one',
          fix: 'Add `targets.python.project_name` (the pip name) to stainlex.yml.',
        },
        collector,
      );
    }
  }
}
