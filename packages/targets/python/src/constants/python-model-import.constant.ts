import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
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
