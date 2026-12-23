import { ModelWireUse } from '@stainlex/sdk-model';
import {
  buildSurfacePositionsFile,
  type IOutputFile,
  type ISurfacePosition,
} from '@stainlex/writer-kit';

import { goTarget, sharedPackageName } from '../constants/go-target.constant.js';
import {
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { GoNamingService } from './go-naming.service.js';

/** A top-level type declaration of a Go file: `type PetStatus string`. */
const typeDeclarationPattern = /^type ([A-Z]\w*) /gm;

/**
 * A typed constant of a `const (...)` block, as every enum value is written, gofmt's alignment
 * included: `\tPetStatusSold      PetStatus = "sold"`.
 */
const enumConstantPattern = /^\t([A-Z]\w*) +[A-Z]\w* += /gm;

/** What a declared model's params form adds to its name (`OwnerParam`). */
const paramFormSuffix = 'Param';

/**
 * Records where each type and enum value the Go writer declares sits on the wire, in the
 * surface-positions sidecar (F41, design 3 §10.2), at the path the surface reader lists it at: its
 * name in the root package, `shared.<Name>` in package `shared`.
 *
 * @remarks
 * Go names a nested type and an enum value after the type that holds it (`PetMeta`, `PetKind`,
 * `PetStatusSold`, `PetNewParamsTag`), so the writer reads the names its own type files declare and
 * gives each the position of the longest known name it starts with:
 * - a declared model is its wire use, except that an object both sides use is a response struct
 *   (`Owner`) and a params form (`OwnerParam`), a request;
 * - a method's params type (`PetNewParams`) is `request`, its own response type
 *   (`PetListResponse`) `response`.
 * A resource's service struct is no data and is not recorded; neither is a name no known name
 * starts. A struct field takes its struct's position when read.
 */
export class GoSurfacePositionService {
  /**
   * @param goNamingService - names the services, the params types and the response types.
   */
  constructor(private readonly goNamingService: GoNamingService) {}

  /**
   * Builds the sidecar of a written SDK.
   *
   * @param sdk - the SDK model as written, and its naming.
   * @param typeFiles - the files that declare the SDK's types: `aliases.go` (whose root aliases of
   *   the `$shared` models are their root names), each resource's, the constants' and package
   *   `shared`'s.
   * @returns `.stainlex/surface-positions.json`.
   */
  buildFile(sdk: IGoSdkContext, typeFiles: readonly IOutputFile[]): IOutputFile {
    const knownPositions = this.mapKnownPositions(sdk);
    const knownNames = [...knownPositions.keys()].sort((left, right) => right.length - left.length);
    const serviceNames = listWrittenResources(sdk.model.resources).map(({ resourcePath }) =>
      this.goNamingService.toServiceName(resourcePath, sdk.namingContext),
    );
    return buildSurfacePositionsFile(
      typeFiles.flatMap(({ path, content }): ISurfacePosition[] => {
        const packagePrefix = path.startsWith(`${sharedPackageName}/`)
          ? `${sharedPackageName}.`
          : '';
        const declaredNames = [
          ...content.matchAll(typeDeclarationPattern),
          ...content.matchAll(enumConstantPattern),
        ].map(([, name]) => name ?? '');
        return declaredNames.flatMap((name) => {
          const knownName = knownNames.find((candidate) => name.startsWith(candidate));
          const position = knownName === undefined ? undefined : knownPositions.get(knownName);
          return position === undefined || serviceNames.includes(name)
            ? []
            : [{ path: `${packagePrefix}${name}`, position }];
        });
      }),
    );
  }

  /**
   * Maps the names whose position the SDK model says: each declared model's forms, and each written
   * method's params and response types.
   *
   * @param sdk - the SDK model as written, and its naming.
   * @returns the positions by Go name.
   */
  private mapKnownPositions(sdk: IGoSdkContext): ReadonlyMap<string, ModelWireUse> {
    const { namingContext } = sdk;
    const methodPositions = listWrittenResources(sdk.model.resources).flatMap((resource) =>
      listWrittenMethods(resource.methods).flatMap((method): Array<[string, ModelWireUse]> => [
        [
          this.goNamingService.toParamsTypeName(resource.resourcePath, method.name, namingContext),
          ModelWireUse.request,
        ],
        [
          this.goNamingService.toMethodResponseTypeName(
            resource.resourcePath,
            method.name,
            namingContext,
          ),
          ModelWireUse.response,
        ],
      ]),
    );
    const modelPositions = sdk.model.models
      .filter(({ excludedTargets }) => !excludedTargets.includes(goTarget))
      .flatMap(({ name, wireUse, nonObjectType }): Array<[string, ModelWireUse]> => {
        const isTwoSidedObject = nonObjectType === null && wireUse === ModelWireUse.both;
        return [
          [name, isTwoSidedObject ? ModelWireUse.response : wireUse],
          [`${name}${paramFormSuffix}`, ModelWireUse.request],
        ];
      });
    return new Map([...methodPositions, ...modelPositions]);
  }
}
