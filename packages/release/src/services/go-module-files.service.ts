import type { IOutputFile } from '@stainlex/writer-kit';

import { goModulePath, goSumPath } from '../constants/go-module-files.constant.js';
import type { IGoRequirement } from '../interfaces/i-go-requirement.js';

/** The line that names the module. */
const moduleLinePattern = /^module\s+(\S+)/mu;

/** A line of a `require`, alone or in its block. A `replace` line has `=>` and is none. */
const requirementPattern = /^\s*(?:require\s+)?([^\s/]+\/\S+)\s+(v\d\S*)(?!.*=>)/u;

/** What the second line of a version in `go.sum` ends its version in. */
const goModSuffix = '/go.mod';

/** Escapes a text for a regular expression. */
const escapePattern = (text: string): string => text.replace(/[$()*+./?[\\\]^{|}]/gu, '\\$&');

/**
 * Reads and rewrites the files a generated CLI's release changes in its Go module: its own path from major version 2 on,
 * and the Go SDK's version with its hashes (F38, M10 task 833).
 *
 * @remarks
 * It changes the lines it must and no other, so what a person added to these files stays (P5).
 */
export class GoModuleFilesService {
  /**
   * Reads the path a module is imported by.
   *
   * @param goMod - the text of `go.mod`.
   * @returns the path, or `null` when no line names it.
   */
  readModulePath(goMod: string): string | null {
    return moduleLinePattern.exec(goMod)?.[1] ?? null;
  }

  /**
   * Lists what a module requires.
   *
   * @param goMod - the text of `go.mod`.
   * @returns each required path with its version, in the file's order.
   */
  listRequirements(goMod: string): IGoRequirement[] {
    return goMod.split('\n').flatMap((line) => {
      const [, path, version] = requirementPattern.exec(line.replace(/\/\/.*$/u, '')) ?? [];
      return path === undefined || version === undefined ? [] : [{ path, version }];
    });
  }

  /**
   * Lists the lines of `go.sum` for one version of a module.
   *
   * @param goSum - the text of `go.sum`.
   * @param requirement - the module and its version.
   * @returns the hash of its source and of its `go.mod`, as far as the file has them.
   */
  listSumLines(goSum: string, { path, version }: IGoRequirement): string[] {
    return goSum
      .split('\n')
      .filter((line) =>
        [`${path} ${version} `, `${path} ${version}${goModSuffix} `].some((start) =>
          line.startsWith(start),
        ),
      );
  }

  /**
   * Raises a module's requirement to another version, with the hashes of that version.
   *
   * @param goMod - the text of `go.mod`, which requires the module.
   * @param goSum - the text of `go.sum`.
   * @param requirement - the module and its new version.
   * @param sumLines - the new version's lines of `go.sum`.
   * @returns both files.
   */
  raiseRequirement(
    goMod: string,
    goSum: string,
    { path, version }: IGoRequirement,
    sumLines: readonly string[],
  ): IOutputFile[] {
    const line = new RegExp(
      `^(\\s*(?:require\\s+)?${escapePattern(path)}\\s+)v\\S+(?!.*=>)`,
      'gmu',
    );
    return [
      { path: goModulePath, content: goMod.replace(line, `$1${version}`) },
      { path: goSumPath, content: this.replaceSumLines(goSum, path, sumLines) },
    ];
  }

  /**
   * Moves a module to another path: its `module` line, its own imports in every Go file, and the `go install` line of the
   * README. An address of the repository keeps its text.
   *
   * @param files - `go.mod`, the Go files and the README.
   * @param from - the path the files have.
   * @param to - the path they get.
   * @returns the files that change.
   */
  moveModule(files: readonly IOutputFile[], from: string, to: string): IOutputFile[] {
    const path = escapePattern(from);
    const moduleLine = new RegExp(`^(module\\s+)${path}(?=\\s|$)`, 'mu');
    const goImport = new RegExp(`"${path}(?=["/])(?!/v\\d+["/])`, 'gu');
    const installedCommand = new RegExp(`(?<![\\w./-])${path}(?=/cmd/)`, 'gu');
    return files.flatMap((file) => {
      const content = file.path.endsWith('.go')
        ? file.content.replace(goImport, `"${to}`)
        : file.content.replace(moduleLine, `$1${to}`).replace(installedCommand, to);
      return content === file.content ? [] : [{ path: file.path, content }];
    });
  }

  /**
   * Says why nobody could install a module as it stands: `go install` refuses a module that replaces another, and a
   * module without the hashes of what it requires does not build.
   *
   * @param goMod - the text of `go.mod`.
   * @param goSum - the text of `go.sum`.
   * @returns the reason, or `null` when there is none.
   */
  findInstallProblem(goMod: string, goSum: string): string | null {
    if (goMod.split('\n').some((line) => line.replace(/\/\/.*$/u, '').includes('=>'))) {
      return "its go.mod replaces a module, which 'go install' refuses";
    }
    const missing = this.listRequirements(goMod).find(
      (requirement) => this.listSumLines(goSum, requirement).length === 0,
    );
    return missing === undefined
      ? null
      : `its go.sum has no line for ${missing.path} ${missing.version}, so that version is not released yet or its hash was never added`;
  }

  /** Puts a module's lines where `go mod tidy` has them: the file is sorted by path. */
  private replaceSumLines(goSum: string, path: string, sumLines: readonly string[]): string {
    const kept = goSum.split('\n').filter((line) => line !== '' && !line.startsWith(`${path} `));
    const following = kept.findIndex((line) => (line.split(' ')[0] ?? '') > path);
    const index = following === -1 ? kept.length : following;
    return `${[...kept.slice(0, index), ...sumLines, ...kept.slice(index)].join('\n')}\n`;
  }
}
