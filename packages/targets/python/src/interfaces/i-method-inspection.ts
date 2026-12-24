import type { IUnwritableShape } from '@stainlex/writer-kit';

import type { IPythonImport } from './i-python-import.js';

/**
 * What the scope check finds of one method: why it is refused, and, when it is written, what its
 * written form imports, so the methods of one resource module can be checked together
 * (`TypesModuleService.findImportRefusal`).
 */
export interface IMethodInspection {
  /** The method's refused shapes; none when it is written. */
  shapes: IUnwritableShape[];
  /** What the written method imports; none when it is refused. */
  imports: readonly IPythonImport[];
}
