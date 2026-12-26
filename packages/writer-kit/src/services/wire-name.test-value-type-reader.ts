import type {
  IModelDefinition,
  IModelTypeReference,
  IPropertyModel,
  ISdkModel,
} from '@stainlex/sdk-model';

import type { IScalarComposition } from '../interfaces/i-scalar-composition.js';
import type { ITestValueTypeReader } from '../ports/test-value-type-reader.port.js';

/**
 * Reads types as the wire carries them, for the target-neutral curl snippet (F36, task 716): every
 * model under its own name, every property written, keyed by its wire name, and no composition
 * decided as a scalar. No SDK's own view of a type (a params model, a field left out of one side)
 * applies to a raw HTTP request.
 */
export class WireNameTestValueTypeReader implements ITestValueTypeReader {
  /** The declared models, by name. */
  private readonly definitions: ReadonlyMap<string, IModelDefinition>;

  /**
   * @param model - the SDK model, whose declared models the reader looks up.
   */
  constructor(model: ISdkModel) {
    this.definitions = new Map(model.models.map((definition) => [definition.name, definition]));
  }

  /** {@inheritDoc ITestValueTypeReader.resolveModelName} Every model is read under its own name. */
  resolveModelName(name: string): string {
    return name;
  }

  /** {@inheritDoc ITestValueTypeReader.findDefinition} */
  findDefinition(name: string): IModelDefinition | undefined {
    return this.definitions.get(name);
  }

  /** {@inheritDoc ITestValueTypeReader.resolveFieldReader} A model's fields are read at the same position. */
  resolveFieldReader(): ITestValueTypeReader {
    return this;
  }

  /** {@inheritDoc ITestValueTypeReader.isPropertyWritten} Every property is on the wire. */
  isPropertyWritten(_property: IPropertyModel): boolean {
    return true;
  }

  /** {@inheritDoc ITestValueTypeReader.resolveComposedModels} */
  resolveComposedModels(composedModels: readonly IModelTypeReference[]): IModelTypeReference[] {
    return [...composedModels];
  }

  /** {@inheritDoc ITestValueTypeReader.resolveScalarComposition} None: the wire has no such type. */
  resolveScalarComposition(): IScalarComposition | null {
    return null;
  }
}
