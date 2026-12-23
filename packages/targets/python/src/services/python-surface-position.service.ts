import { type IModelDefinition, type ISdkModel, ModelWireUse } from '@stainlex/sdk-model';
import {
  buildSurfacePositionsFile,
  type IOutputFile,
  type ISurfacePosition,
} from '@stainlex/writer-kit';

import type { IPythonTypeModule } from '../interfaces/i-python-type-module.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonNamingService } from './python-naming.service.js';

/** The package that re-exports the `$shared` models' names, where the reader lists them. */
const typesPackage = 'types';

/** The package of the `$shared` models, whose names `types` re-exports as well. */
const sharedPackage = 'types.shared';

/**
 * Records where each type the Python writer declares under `types/` sits on the wire, in the
 * surface-positions sidecar (F41, design 3 §10.2), under the path the surface reader lists it at:
 * its package and its exported name (`types.Pet`, `types.pets.Vaccination`), and `types.<Name>` for
 * a `$shared` model, the path the reader lists it at (`types/__init__.py` re-exports it).
 *
 * @remarks
 * A declared model's response form is `response` when it has a params twin, else its wire use (a
 * closed enum both sides use is one `Literal` alias, so `both`); its params twin (`OwnerParam`) and
 * a method's params type are `request`; a method's response type and a webhook event type
 * `response`. A member takes its type's position when read.
 */
export class PythonSurfacePositionService {
  /**
   * @param pythonLayoutService - lists the written models and says which have a params twin.
   * @param pythonNamingService - names a params twin.
   */
  constructor(
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly pythonNamingService: PythonNamingService,
  ) {}

  /**
   * Builds the sidecar of a written SDK.
   *
   * @param model - the SDK model, as the writer writes it.
   * @param typeModules - every `types/` module the writer writes.
   * @returns `.stainlex/surface-positions.json`.
   */
  buildFile(model: ISdkModel, typeModules: readonly IPythonTypeModule[]): IOutputFile {
    const positionsByName = this.mapPositionsByName(model);
    return buildSurfacePositionsFile(
      typeModules.map(({ modulePath, exportedName }): ISurfacePosition => {
        const typePackage = modulePath.slice(0, -1).join('.');
        const position = positionsByName.get(exportedName) ?? ModelWireUse.response;
        const exportingPackage = typePackage === sharedPackage ? typesPackage : typePackage;
        return { path: `${exportingPackage}.${exportedName}`, position };
      }),
    );
  }

  /**
   * Maps the names whose position is not `response`: each declared model's forms and each method's
   * params type.
   *
   * @param model - the SDK model.
   * @returns the positions by exported name.
   */
  private mapPositionsByName(model: ISdkModel): ReadonlyMap<string, ModelWireUse> {
    const paramsNames = this.pythonLayoutService
      .listWrittenResources(model)
      .flatMap(({ resource }) => this.pythonLayoutService.listWrittenMethods(resource.methods))
      .flatMap(({ paramsTypeName }) => (paramsTypeName === null ? [] : [paramsTypeName]));
    return new Map([
      ...paramsNames.map((name): [string, ModelWireUse] => [name, ModelWireUse.request]),
      ...this.pythonLayoutService
        .listWrittenModels(model)
        .flatMap((definition) => this.listModelPositions(definition)),
    ]);
  }

  /**
   * Gives a declared model's forms their positions: its response form, then its params twin's.
   *
   * @param definition - the declared model.
   * @returns each form's name with its position.
   */
  private listModelPositions(definition: IModelDefinition): Array<[string, ModelWireUse]> {
    if (!this.pythonLayoutService.hasParamTwin(definition)) {
      return [[definition.name, definition.wireUse]];
    }
    return [
      [definition.name, ModelWireUse.response],
      [this.pythonNamingService.toParamTypeName(definition.name), ModelWireUse.request],
    ];
  }
}
