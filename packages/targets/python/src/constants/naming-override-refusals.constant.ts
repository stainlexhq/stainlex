import type { IModelDefinition } from '@stainlex/sdk-model';
import { typeNameCategory } from '@stainlex/writer-kit';

import type { IPythonNameScope } from '../interfaces/i-python-name-scope.js';
import type { IRefusalCheck } from '../interfaces/i-refusal-check.js';
import { pythonImports } from './python-imports.constant.js';
import { pythonTarget } from './python-target.constant.js';
import { pythonTypeRefusalRows as typeRows } from './python-type-refusal-rows.constant.js';
import { toNameClashRefusal } from './unwritable-shape-rules.constant.js';

/** A Python class name: letters and digits, opening with a letter (PascalCase is cased from it). */
const classNamePattern = /^[A-Za-z][A-Za-z0-9]*$/;

/** The PascalCase names the generated modules import (`BaseModel`, `List`, `TypedDict`, ...), as bound. */
const importedTypeNames: readonly string[] = Object.values(pythonImports)
  .map(({ name }) => name.split(' as ').at(-1) ?? name)
  .filter((name) => /^[A-Z]/.test(name));

/**
 * Where a renamed model's name lands: a class in its own module under `types/`, re-exported by the
 * `types` package's `__init__`. A sibling module that imports the renamed model also imports the
 * library names above (`importedTypeNames`), so a model renamed to one would bind a name twice.
 */
const typeNameScope: IPythonNameScope = {
  owner: 'types package',
  memberNames: [],
  importedNames: importedTypeNames,
  isPrivateNameTaken: true,
  isParameter: false,
  paramsModuleName: null,
};

/**
 * The refusals of a declared model's `python` naming overrides (F7, task 479). Only `type_name` is
 * honoured: it renames the class, its module and its export (`A types/raw_content_block_start_event.py:42`,
 * `A types/__init__.py:143@40155da`). Any other `python` category is refused, since no pinned SDK
 * shows what it changes; another language's entries change nothing here (D31). A model renamed by a
 * `type_name` takes the writer's one identifier-clash check (`toNameClashRefusal`) on its new name,
 * which refuses a name the generated modules import.
 *
 * @param definition - the model, as renamed by `PythonNamingOverrideService`.
 * @returns the checks: none when the model has no `python` override.
 */
export function toNamingOverrideRefusals(definition: IModelDefinition): IRefusalCheck[] {
  const pythonOverrides = definition.namingOverrides.filter(
    ({ target }) => target === pythonTarget,
  );
  const unhonoured = pythonOverrides.find(({ category }) => category !== typeNameCategory);
  if (unhonoured !== undefined) {
    return [
      {
        isRefused: true,
        row: typeRows.namingOverrideCategory,
        reason: `a python naming override of category ${unhonoured.category}, which no pinned SDK shows`,
      },
    ];
  }
  if (pythonOverrides.length === 0) {
    return [];
  }
  const clash = toNameClashRefusal(definition.name, typeNameScope);
  return [
    {
      isRefused: !classNamePattern.test(definition.name),
      row: typeRows.typeNameNotClass,
      reason: `the type name ${definition.name}, which is no Python class identifier`,
    },
    ...(clash === undefined ? [] : [clash]),
  ];
}
