import type { IPropertyModel } from '@stainlex/sdk-model';
import { WireNameTestValueTypeReader } from '@stainlex/writer-kit';

import { listRequestProperties } from '../constants/go-written-scope.constant.js';

/**
 * Reads types as a Go sample sends them (R-M): by wire name, without the properties a params form does not
 * declare (`listRequestProperties`).
 */
export class GoSampleTestValueTypeReader extends WireNameTestValueTypeReader {
  /** {@inheritDoc ITestValueTypeReader.isPropertyWritten} */
  override isPropertyWritten(property: IPropertyModel): boolean {
    return listRequestProperties([property]).length > 0;
  }
}
