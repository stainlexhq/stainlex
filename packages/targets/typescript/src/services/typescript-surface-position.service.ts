import { type IModelDefinition, type ISdkModel, ModelWireUse } from '@stainlex/sdk-model';
import {
  buildSurfacePositionsFile,
  type IOutputFile,
  type ISurfacePosition,
} from '@stainlex/writer-kit';

import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ISurfacePositionParts } from '../interfaces/i-surface-position-parts.js';
import type { ITypeNamespaceEntry } from '../interfaces/i-type-namespace-entry.js';

/**
 * Records where each data type the TypeScript writer declares sits on the wire, in the
 * surface-positions sidecar (F41, design 3 §10.2), under every path the surface reader lists it at.
 *
 * @remarks
 * - A declared model is written at its wire use, except that a model with a Param form (TS-2) or a
 *   params model is its response form, and the Param form (`PetStatusParam`) is the request form. A
 *   method's params types are `request`; its response, stream event and page alias types `response`.
 *   A websocket or webhook type is not recorded: the reader judges it as `both`.
 * - Paths: a type is reached under the client's namespace when its resource is top-level or a
 *   models-only file, or it is a client method's (`Acme.Pet`); under its resource class's namespace
 *   (`Acme.Pets.Pet`); and under its parent resource's namespace (`Acme.Pets.Vaccination`). A nested
 *   type (`Acme.Pet.Meta`) and a member take their enclosing type's position when read.
 */
export class TypeScriptSurfacePositionService {
  /**
   * @param parts - the layout, namespace, declaration and type-position services the names come from.
   */
  constructor(private readonly parts: ISurfacePositionParts) {}

  /**
   * Builds the sidecar of a written SDK.
   *
   * @param model - the SDK model, as the writer writes it.
   * @returns `.stainlex/surface-positions.json`.
   */
  buildFile(model: ISdkModel): IOutputFile {
    const positionsByName = this.mapPositionsByName(model);
    const clientName = model.client.className;
    const locations = this.parts.resourceLayoutService.listWrittenResources(model);
    const clientMethods = this.parts.resourceLayoutService.listWrittenMethods(model.client.methods);
    const fileOnlyNames =
      this.parts.resourceTypeDeclarationService.listFileOnlyTypeNames(clientMethods);
    const clientTypeNames = [
      ...this.parts.resourceLayoutService
        .listModelOnlyResourcePaths(model)
        .flatMap((resourcePath) =>
          this.parts.resourceNamespaceService.listModelTypeNames(resourcePath, model),
        ),
      ...this.parts.resourceTypeDeclarationService
        .listMethodTypeNames(clientMethods, model)
        .filter((name) => !fileOnlyNames.includes(name)),
    ];
    const recorded: ITypeNamespaceEntry[] = [
      ...clientTypeNames.map((name) => ({ name, namespace: [clientName] })),
      ...locations.flatMap((location) =>
        this.listLocationTypes(location, locations, model, clientName),
      ),
    ];
    return buildSurfacePositionsFile(
      recorded.flatMap(({ name, namespace }): ISurfacePosition[] => {
        const position = positionsByName.get(name);
        return position === undefined ? [] : [{ path: [...namespace, name].join('.'), position }];
      }),
    );
  }

  /**
   * Lists the namespaces each type of one resource file is reached under.
   *
   * @param location - the resource.
   * @param locations - every written resource.
   * @param model - the SDK model.
   * @param clientName - the client class, the root namespace.
   * @returns each exported type name with one namespace it is reached under.
   */
  private listLocationTypes(
    location: IResourceLocation,
    locations: readonly IResourceLocation[],
    model: ISdkModel,
    clientName: string,
  ): ITypeNamespaceEntry[] {
    const classNamesByKey = new Map(
      locations.map(({ names, className }) => [names.join('/'), className]),
    );
    const classPath = location.names.map(
      (_name, index) => classNamesByKey.get(location.names.slice(0, index + 1).join('/')) ?? '',
    );
    const fileOnlyNames = this.parts.resourceTypeDeclarationService.listFileOnlyTypeNames(
      this.parts.resourceLayoutService.listWrittenMethods(location.resource.methods),
    );
    const namespaces = [
      [clientName, ...classPath],
      [clientName, ...classPath.slice(0, -1)],
    ];
    return this.parts.resourceNamespaceService
      .listExportedTypeNames(location, model)
      .filter((name) => !fileOnlyNames.includes(name))
      .flatMap((name) => namespaces.map((namespace) => ({ name, namespace })));
  }

  /**
   * Maps each type name the writer declares to its position.
   *
   * @param model - the SDK model.
   * @returns the positions by type name.
   */
  private mapPositionsByName(model: ISdkModel): ReadonlyMap<string, ModelWireUse> {
    const methods = [
      ...this.parts.resourceLayoutService
        .listWrittenResources(model)
        .flatMap(({ resource }) =>
          this.parts.resourceLayoutService.listWrittenMethods(resource.methods),
        ),
      ...this.parts.resourceLayoutService.listWrittenMethods(model.client.methods),
    ];
    const methodPositions = methods.flatMap((method): Array<[string, ModelWireUse]> => {
      const paramsNames = this.parts.methodTypeDeclarationService.listParamsTypeNames(method);
      return [
        ...this.parts.resourceTypeDeclarationService
          .listMethodTypeNames([method], model)
          .filter((name) => !paramsNames.includes(name))
          .map((name): [string, ModelWireUse] => [name, ModelWireUse.response]),
        ...paramsNames.map((name): [string, ModelWireUse] => [name, ModelWireUse.request]),
      ];
    });
    return new Map([
      ...methodPositions,
      ...model.models.flatMap((definition) => this.listModelPositions(definition, model.models)),
    ]);
  }

  /**
   * Gives a declared model's forms their positions: its own form, then its Param form's.
   *
   * @param definition - the declared model.
   * @param models - every declared model.
   * @returns each form's name with its position.
   */
  private listModelPositions(
    definition: IModelDefinition,
    models: readonly IModelDefinition[],
  ): Array<[string, ModelWireUse]> {
    const [ownName, paramName] = this.parts.typePositionService.listTypeNames(definition, models);
    const hasRequestForm = paramName !== undefined || definition.paramsModelName !== null;
    const ownPosition =
      hasRequestForm && definition.wireUse !== ModelWireUse.request
        ? ModelWireUse.response
        : definition.wireUse;
    return [
      [ownName ?? definition.name, ownPosition],
      ...(paramName === undefined
        ? []
        : [[paramName, ModelWireUse.request] satisfies [string, ModelWireUse]]),
    ];
  }
}
