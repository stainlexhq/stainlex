import type { IModelTypeReference, IPropertyModel, ISdkModel } from '@stainlex/sdk-model';
import { type ITestValueTypeReader, WireNameTestValueTypeReader } from '@stainlex/writer-kit';

import { listRequestProperties } from '../constants/go-written-scope.constant.js';

/**
 * Reads types as a Go sample sends them (R-M): by wire name, without the properties a params form does not
 * declare (`listRequestProperties`), and a model with a `param_model` as that params model, where the request
 * itself names it (`GoNamingService.toMethodWithParamsModels`).
 */
export class GoSampleTestValueTypeReader extends WireNameTestValueTypeReader {
  /**
   * @param model - the SDK model.
   * @param isModelField - whether the types are the fields of a declared model, which name what its spec names.
   */
  constructor(
    private readonly model: ISdkModel,
    private readonly isModelField = false,
  ) {
    super(model);
  }

  /** {@inheritDoc ITestValueTypeReader.resolveModelName} */
  override resolveModelName(name: string): string {
    const paramsModelName = this.isModelField ? null : this.findDefinition(name)?.paramsModelName;
    return paramsModelName ?? name;
  }

  /** {@inheritDoc ITestValueTypeReader.resolveFieldReader} */
  override resolveFieldReader(): ITestValueTypeReader {
    return new GoSampleTestValueTypeReader(this.model, true);
  }

  /** {@inheritDoc ITestValueTypeReader.resolveComposedModels} */
  override resolveComposedModels(
    composedModels: readonly IModelTypeReference[],
  ): IModelTypeReference[] {
    return composedModels.map((reference) => ({
      ...reference,
      name: this.resolveModelName(reference.name),
    }));
  }

  /** {@inheritDoc ITestValueTypeReader.isPropertyWritten} */
  override isPropertyWritten(property: IPropertyModel): boolean {
    return listRequestProperties([property]).length > 0;
  }
}
