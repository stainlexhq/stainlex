import { type IShapeRefusal, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { pythonTypeRefusalRows } from '../constants/python-type-refusal-rows.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonModuleSource } from '../interfaces/i-python-module-source.js';
import type { IPythonTypeModule } from '../interfaces/i-python-type-module.js';
import type { IModuleImportNames } from '../interfaces/i-module-import-names.js';

/**
 * Assembles a module of the SDK's `types/` package from its statements: the imports, `__all__`, then
 * the statements, in the observed layout (`O types/agency_retrieve_response.py:1-14@b90fe1f`).
 *
 * @remarks
 * - A params module and the `types/__init__.py` start with `from __future__ import annotations`
 *   (`A types/completion_create_params.py:3@40155da`, `O types/__init__.py:3@b90fe1f`); a model
 *   module does not (`O types/agency_retrieve_response.py:3@b90fe1f`).
 * - A class is preceded by two blank lines and any other statement by one, as the observed modules
 *   are (`A types/model.py:8-10@40155da` for a `TypeAlias`); the formatter puts two after a class.
 * - Only the names the statements use are imported, one line per module, so the output has no unused
 *   import (appendix §C.1). Their order and grouping is left to the formatter's import sort (the
 *   observed `length-sort`, task 418), so it is not fixed here.
 * - A whole library module is `import <name>` (`O types/schedule_for_stop_retrieve_params.py:5@b90fe1f`).
 *   Beside a name of the same spelling imported from a module (`from datetime import datetime`),
 *   which would shadow it, it is refused (UNCONFIRMED: no pinned module has both).
 * - A package module is imported relatively (`from .._models import BaseModel`,
 *   `from .shared.references import References`; O types/agency_retrieve_response.py:7-8@b90fe1f).
 */
export class TypesModuleService {
  /**
   * Assembles one module.
   *
   * @param source - the module's path, exported name, `__all__` and statements.
   * @returns the module, unformatted and without its header.
   */
  assembleModule(source: IPythonModuleSource): IPythonTypeModule {
    const directory = source.modulePath.slice(0, -1);
    const importLines = this.renderImports(
      source.blocks.flatMap((block) => block.imports),
      directory,
    );
    const lines = [
      ...(source.hasFutureAnnotations ? ['from __future__ import annotations', ''] : []),
      ...importLines,
      '',
      `__all__ = [${source.publicNames.map((name) => JSON.stringify(name)).join(', ')}]`,
      ...source.blocks.flatMap((block) => [
        ...(block.lines[0]?.startsWith('class ') === true ? ['', ''] : ['']),
        ...block.lines,
      ]),
      '',
    ];
    return {
      modulePath: source.modulePath,
      exportedName: source.exportedName,
      content: lines.join('\n'),
    };
  }

  /**
   * Writes the import statements of a module of the package: one `from … import …` per module, each
   * name once, and `import <name>` for a whole module, in first-use order (the formatter's import
   * sort orders them).
   *
   * @param imports - the names the module's statements use, possibly repeated.
   * @param directory - the module's directory, as segments from the package root.
   * @returns the statements.
   * @throws UnwritableSdkModelException for a whole module beside a name it would be shadowed by.
   */
  renderImports(imports: readonly IPythonImport[], directory: readonly string[]): string[] {
    const groups = this.groupImports(imports, directory);
    const wholeModules = groups.find(({ module }) => module === '')?.names ?? [];
    for (const { module, names } of groups.filter((group) => group.module !== '')) {
      const shadowingName = names.find((name) => wholeModules.includes(name));
      if (shadowingName !== undefined) {
        throw new UnwritableSdkModelException(
          pythonTarget,
          `a module of ${directory.join('.')}`,
          `the ${shadowingName} module beside the name ${shadowingName} imported from ${module}, which no pinned SDK shows`,
          pythonTypeRefusalRows.shadowedModule,
        );
      }
    }
    this.assertNoNameFromTwoModules(groups, directory);
    return groups.map(({ module, names }) =>
      module === '' ? `import ${names.join(', ')}` : `from ${module} import ${names.join(', ')}`,
    );
  }

  /**
   * Checks the imports of a module before it is written, as `renderImports` would: a whole module
   * beside a name of its spelling, or one name from two modules. The scope finder runs it over a
   * resource module's methods together, which it writes one by one, so the clash of a `$shared` model
   * returned by one method and its params twin taken by another is found at inspect (task 1327
   * follow-up, controller ruling).
   *
   * @param imports - the names the module's statements use, possibly repeated.
   * @param directory - the module's directory, as segments from the package root.
   * @returns why the imports cannot be written, or `null` when they can.
   */
  findImportRefusal(
    imports: readonly IPythonImport[],
    directory: readonly string[],
  ): IShapeRefusal | null {
    try {
      this.renderImports(imports, directory);
      return null;
    } catch (error) {
      if (error instanceof UnwritableSdkModelException && error.row !== undefined) {
        return { row: error.row, reason: error.reason };
      }
      throw error;
    }
  }

  /**
   * Writes a package module's path relative to a directory of the package.
   *
   * @param directory - the importing module's directory, as segments from the package root.
   * @param modulePath - the imported module, as segments from the package root.
   * @returns the relative path, such as `..` + `_models` or `.shared.references`.
   */
  toRelativeModule(directory: readonly string[], modulePath: readonly string[]): string {
    let shared = 0;
    while (
      shared < directory.length &&
      shared < modulePath.length - 1 &&
      directory[shared] === modulePath[shared]
    ) {
      shared += 1;
    }
    const dots = '.'.repeat(1 + directory.length - shared);
    return `${dots}${modulePath.slice(shared).join('.')}`;
  }

  /**
   * Refuses one name imported from two modules, which the second import would shadow: a `$shared`
   * model beside its params twin, both named as the model (task 1327). No pinned SDK shows a module
   * that uses both, so how Stainless tells them apart is UNCONFIRMED.
   *
   * @param groups - each module and its names.
   * @param directory - the importing module's directory, which names the refusal.
   * @throws UnwritableSdkModelException for such a name.
   */
  private assertNoNameFromTwoModules(
    groups: readonly IModuleImportNames[],
    directory: readonly string[],
  ): void {
    const names = groups.flatMap((group) => group.names);
    const clashingName = names.find((name, index) => names.indexOf(name) !== index);
    if (clashingName !== undefined) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        `a module of ${directory.join('.')}`,
        `the name ${clashingName} imported from two modules, which no pinned SDK shows`,
        pythonTypeRefusalRows.importedNameClash,
      );
    }
  }

  /**
   * Groups the imports by the module they are written from, each name once, in first-use order.
   *
   * @param imports - the names the statements use.
   * @param directory - the importing module's directory, which a package module is relative to.
   * @returns each module and its names.
   */
  private groupImports(
    imports: readonly IPythonImport[],
    directory: readonly string[],
  ): IModuleImportNames[] {
    const namesByModule = new Map<string, string[]>();
    for (const { module, name, isPackageModule } of imports) {
      const writtenModule = isPackageModule
        ? this.toRelativeModule(directory, module.split('.'))
        : module;
      const names = namesByModule.get(writtenModule) ?? [];
      if (!names.includes(name)) {
        names.push(name);
      }
      namesByModule.set(writtenModule, names);
    }
    return [...namesByModule.entries()].map(([module, names]) => ({ module, names }));
  }
}
