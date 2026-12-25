import type { IPropertyModel } from '@stainlex/sdk-model';
import { WireNameTestValueTypeReader } from '@stainlex/writer-kit';

import { isExcludedFromCli } from '../constants/cli-written-scope.constant.js';

/**
 * Reads types as a command sends them: by wire name, without the properties a request leaves out, which
 * have no flag either (`CliFlagTypeService.listObjectFields`).
 */
export class CliTestValueTypeReader extends WireNameTestValueTypeReader {
  /** {@inheritDoc ITestValueTypeReader.isPropertyWritten} */
  override isPropertyWritten({ excludedTargets, isReadOnly }: IPropertyModel): boolean {
    return !isReadOnly && !isExcludedFromCli(excludedTargets);
  }
}
