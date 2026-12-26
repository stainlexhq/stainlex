import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';

/**
 * Names a declared model's class in the module that uses it, with its import: its own name, or, when a
 * class the module declares for an inline object has that name and would hide it, the name and `Model`,
 * repeated until no class or model has it (`from .status import Status as StatusModel`; R-D).
 *
 * @remarks
 * The nested class keeps its name, which the SDK's users see. No pinned SDK shows the clash, so the
 * import's name is UNCONFIRMED.
 *
 * @param className - the class.
 * @param module - its module, as a dotted path from the package root.
 * @param scope - where the class is used.
 * @returns the name to write and the import it needs.
 */
export function toModelImport(
  className: string,
  module: string,
  scope: IPythonTypeScope,
): IPythonAnnotation {
  const { modelsByName, nestedClassNames = [] } = scope;
  let text = className;
  while (nestedClassNames.includes(text) || (text !== className && modelsByName.has(text))) {
    text = `${text}Model`;
  }
  const name = text === className ? className : `${className} as ${text}`;
  return { text, imports: [{ module, name, isPackageModule: true }] };
}

/** The library module whose names a class of an inline object can hide, such as a property `list`. */
const typingModule = 'typing';

/**
 * Imports a library name under another when a class the module declares for an inline object has that
 * name and would hide it: `list: [{...}]` declares `class List`, so the module writes
 * `from typing import List as TypingList`. Any other import is returned as it is.
 *
 * @remarks
 * The nested class keeps its name, as beside a declared model (`toModelImport`). No pinned SDK shows
 * the clash, so the import's name is UNCONFIRMED.
 *
 * @param libraryImport - the import, such as `typing`'s `List`.
 * @param scope - where the name is used.
 * @returns the name to write and the import it needs.
 */
export function toLibraryName(
  libraryImport: IPythonImport,
  scope: IPythonTypeScope,
): IPythonAnnotation {
  const { nestedClassNames = [], modelsByName } = scope;
  const { module, name } = libraryImport;
  if (module !== typingModule || !nestedClassNames.includes(name)) {
    return { text: name, imports: [libraryImport] };
  }
  let text = `Typing${name}`;
  while (nestedClassNames.includes(text) || modelsByName.has(text)) {
    text = `Typing${text}`;
  }
  return { text, imports: [{ ...libraryImport, name: `${name} as ${text}` }] };
}
