import type { IPropertyModel, ISdkModel } from '@stainlex/sdk-model';
import { type ITestValueContext, WireNameTestValueTypeReader } from '@stainlex/writer-kit';

import { listRequestProperties } from '../constants/go-written-scope.constant.js';

/**
 * Reads types as a Go sample sends them (R-M): by wire name, without the properties a params form does not
 * declare (`listRequestProperties`). A type names the model Go writes already: the request's own types are settled
 * (`settleParamsFields`), and a declared model's fields name what its spec names.
 */
export class GoSampleTestValueTypeReader extends WireNameTestValueTypeReader {
  /** {@inheritDoc ITestValueTypeReader.isPropertyWritten} */
  override isPropertyWritten(property: IPropertyModel): boolean {
    return listRequestProperties([property]).length > 0;
  }
}

/**
 * The context a value with its required fields alone is derived in, its findings read by nobody: a value
 * nothing satisfies is no value.
 *
 * @param model - the SDK model.
 * @returns the context.
 */
export const toRequiredValueContext = (model: ISdkModel): ITestValueContext => ({
  includesOptional: false,
  model,
  typeReader: new GoSampleTestValueTypeReader(model),
  isCoerced: false,
  modelsInProgress: [],
  findings: { shapes: [], subject: 'a field', specPointer: null },
});
