import type { IOutputFile } from '@stainlex/writer-kit';

import type { IGoRequirement } from '../interfaces/i-go-requirement.js';

/** The line that names the module. */
const moduleLinePattern = /^module\s+(\S+)/mu;

/** A `require` block, or a `require` of one line, in a `go.mod` without its comments. */
const requirePattern = /^[\t ]*require(?:\s*\(([^)]*)\)|[\t ]+([^\s(].*)$)/gmu;

/** What the second line of a version in `go.sum` ends its version in. */
const goModSuffix = '/go.mod';

/** Drops the comment that ends a line of a `go.mod`. */
const dropComment = (line: string): string => line.split('//', 1).join('');

/** Escapes a text for a regular expression. */
const escapePattern = (text: string): string => text.replace(/[$()*+./?[\\\]^{|}]/gu, '\\$&');

/**
 * Reads, and for the module's own path rewrites, the files a generated CLI's release changes in its Go module: its own path from major version 2 on,
 * and what it requires (F38, M10 task 833).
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
   * Lists what a module requires, from the `require` lines and blocks alone: an `exclude` block has lines of the same form.
   *
   * @param goMod - the text of `go.mod`.
   * @returns each required path with its version, in the file's order.
   */
  listRequirements(goMod: string): IGoRequirement[] {
    const text = goMod.split('\n').map(dropComment).join('\n').replaceAll(/["`]/gu, '');
    return [...text.matchAll(requirePattern)]
      .flatMap(([, block, line]) => (block ?? line ?? '').split('\n'))
      .flatMap((line) => {
        const [path = '', version] = line.trim().split(/\s+/u);
        return version === undefined ? [] : [{ path, version }];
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
    if (goMod.split('\n').some((line) => dropComment(line).includes('=>'))) {
      return "its go.mod replaces a module, which 'go install' refuses";
    }
    const missing = this.listRequirements(goMod).find(
      (requirement) => this.listSumLines(goSum, requirement).length === 0,
    );
    return missing === undefined
      ? null
      : `its go.sum has no line for ${missing.path} ${missing.version}, so that version is not released yet or its hash was never added`;
  }
}
