import { type ISdkModel, type ISecuritySchemeModel, SecuritySchemeKind } from '@stainlex/sdk-model';
import { type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';

import { isClientCredentialsScheme } from '../constants/client-credentials-scheme.constant.js';
import {
  clientMemberNames,
  constructorOptionNames,
  tokenReplayMemberNames,
} from '../constants/client-member-names.constant.js';
import {
  errorsNamespaceName,
  jsonLinesDecoderTypeName,
  sharedNamespaceName,
  streamTypeName,
  versionConstantName,
} from '../constants/reserved-type-names.constant.js';
import { listSharedNamespaceModelNames } from '../constants/shared-namespace.constant.js';
import { toBaseClassName } from '../constants/tree-shaking.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { toUnwritableShape } from '../constants/unwritable-shape-owners.constant.js';
import type { ResourceLayoutService } from './resource-layout.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** The end of every collision's description. */
const collisionText = 'is already a member of the client class';

/** The end of the description of a model or resource named like a fixed member of the namespace. */
const namespaceCollisionText = 'is already a member of the client namespace';

/**
 * The end of the description of a model or resource named like a runtime export the client file
 * imports. Refused wherever it is declared, whether or not that file imports it, which is
 * conservative (UNCONFIRMED: no source shows which layouts collide).
 */
const runtimeExportCollisionText = 'collides with a runtime export of the SDK';

/** The runtime exports the client file imports, which a model or resource may not be named. */
const runtimeExportNames: readonly string[] = [
  errorsNamespaceName,
  jsonLinesDecoderTypeName,
  streamTypeName,
  versionConstantName,
];

/** Ends the description of a model or resource named like a fixed namespace member. */
const toNamespaceCollisionText = (name: string): string =>
  runtimeExportNames.includes(name) ? runtimeExportCollisionText : namespaceCollisionText;

/** The end of the description of a name that is another resource's base class under tree shaking. */
const baseClassCollisionText = 'is the base class `enable_treeshaking` writes for another resource';

/** The end of the description of a name the `$shared` models' namespace import takes (U-54). */
const sharedNamespaceCollisionText =
  'is the namespace a $shared model named like a resource class is written through';

/** The end of the description of an option named like one the constructor already takes. */
const constructorCollisionText = 'is already taken by the client constructor';

/**
 * Lists the names that would declare one member of the generated client twice, which would not
 * compile (P1): a scheme helper, an option field, a top-level resource property or a `$client`
 * method named like a member of `Base<Client>` or like each other (rulings OD-5 and the task 22 review,
 * I2; UNCONFIRMED against Stainless, owner F21).
 *
 * @remarks
 * Split out of `ClientShapeService`, which lists the rest of what the client cannot hold; it reads the
 * names the same way the writers write them: options through `toOptionName`, helpers through
 * `toAuthHelperName`, resources and methods through `ResourceLayoutService`.
 */
export class ClientMemberShapeService {
  /**
   * @param typeScriptNamingService - cases option, helper and method names as the writers do.
   * @param resourceLayoutService - lists the written resources and client methods.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly resourceLayoutService: ResourceLayoutService,
  ) {}

  /**
   * Lists every member name collision of the client, as `clientMemberCollision` shapes.
   *
   * @param model - the SDK model.
   * @returns the shapes: scheme helpers, then options, then top-level resources, then `$client`
   *   methods, then names the client's namespace already holds, each in model order.
   */
  listMemberShapes(model: ISdkModel): IUnwritableShape[] {
    const helperNames = this.listHelperNames(model);
    const baseMemberNames = [...this.listBaseMemberNames(model), ...helperNames];
    return [
      ...this.listHelperShapes(model, helperNames),
      ...this.listOptionShapes(model, baseMemberNames),
      ...this.listResourceShapes(model, baseMemberNames),
      ...this.listMethodShapes(model, baseMemberNames),
      ...this.listNamespaceShapes(model),
      ...this.listBaseClassShapes(model),
      ...this.listSharedNamespaceShapes(model),
    ];
  }

  /**
   * Lists each resource class and each model named `Shared` when a `$shared` model is written
   * through the `Shared` namespace (F21; U-54), which a file declaring the name and importing the
   * namespace would declare twice. Refused wherever it is declared, as a runtime export is, which is
   * conservative (UNCONFIRMED: no pin shows the clash).
   */
  private listSharedNamespaceShapes(model: ISdkModel): IUnwritableShape[] {
    const locations = this.resourceLayoutService.listWrittenResources(model);
    const classNames = new Set(locations.map(({ className }) => className));
    if (listSharedNamespaceModelNames(model.models, classNames).size === 0) {
      return [];
    }
    const resourceShapes = locations
      .filter(({ className }) => className === sharedNamespaceName)
      .map(({ names, className }) =>
        toUnwritableShape(
          UnwritableShapeKind.clientMemberCollision,
          null,
          `resource ${names.join('.')}: ${className} ${sharedNamespaceCollisionText}`,
          `resources.${names.join('.')}`,
        ),
      );
    const modelShapes = model.models
      .filter(
        ({ name, excludedTargets }) =>
          name === sharedNamespaceName && !excludedTargets.includes(typescriptTarget),
      )
      .map(({ name, specPointer }) =>
        toUnwritableShape(
          UnwritableShapeKind.clientMemberCollision,
          specPointer,
          `model ${name}: ${name} ${sharedNamespaceCollisionText}`,
        ),
      );
    return [...resourceShapes, ...modelShapes];
  }

  /**
   * With `enable_treeshaking`, lists each resource or model named like another resource's base class
   * (`Base<Resource>`), which the resource index and the client namespace would export twice. Raised
   * as `clientMemberCollision`, a name the client's namespace already holds; a resource named
   * `Base` and another resource's name is refused, UNCONFIRMED: no source shows what Stainless does
   * (F21, M5c task 507).
   */
  private listBaseClassShapes(model: ISdkModel): IUnwritableShape[] {
    if (!model.client.isTreeShakable) {
      return [];
    }
    const locations = this.resourceLayoutService.listWrittenResources(model);
    const baseClassNames = locations.map(({ className }) => toBaseClassName(className));
    const resourceShapes = locations
      .filter(({ className }) => baseClassNames.includes(className))
      .map(({ names, className }) =>
        toUnwritableShape(
          UnwritableShapeKind.clientMemberCollision,
          null,
          `resource ${names.join('.')}: ${className} ${baseClassCollisionText}`,
          `resources.${names.join('.')}`,
        ),
      );
    const modelShapes = [
      ...locations.map(({ names }) => names),
      ...this.resourceLayoutService.listModelOnlyResourcePaths(model),
    ]
      .flatMap((resourcePath) => this.resourceLayoutService.listWrittenModels(resourcePath, model))
      .filter(({ name }) => baseClassNames.includes(name))
      .map(({ name, specPointer }) =>
        toUnwritableShape(
          UnwritableShapeKind.clientMemberCollision,
          specPointer,
          `model ${name}: ${name} ${baseClassCollisionText}`,
        ),
      );
    return [...resourceShapes, ...modelShapes];
  }

  /**
   * Lists each top-level resource class, and each model the root index re-exports (a top-level
   * resource's or a models-only file's), named like a fixed member of the client's namespace
   * (`ClientNamespaceService`): `RequestOptions`, a page class, or its `Params` or `Response` type,
   * which the namespace would declare twice (OD-56), or a runtime export the client file imports
   * (`Errors`, `JSONLDecoder`, `Stream`, `VERSION`, task 116). A method type named like one is not
   * listed (recorded in the task 118 report).
   */
  private listNamespaceShapes(model: ISdkModel): IUnwritableShape[] {
    const fixedNames = [
      'RequestOptions',
      ...runtimeExportNames,
      ...model.paginationSchemes.flatMap(({ name }) => {
        const className = this.typeScriptNamingService.toPascalCase(name, model.casing);
        return [className, `${className}Params`, `${className}Response`];
      }),
    ];
    const topLevelResources = this.resourceLayoutService
      .listWrittenResources(model)
      .filter(({ names }) => names.length === 1);
    const resourceShapes = topLevelResources
      .filter(({ className }) => fixedNames.includes(className))
      .map(({ names, className }) =>
        toUnwritableShape(
          UnwritableShapeKind.clientMemberCollision,
          null,
          `resource ${names.join('.')}: ${className} ${toNamespaceCollisionText(className)}`,
          `resources.${names.join('.')}`,
        ),
      );
    const modelShapes = [
      ...topLevelResources.map(({ names }) => names),
      ...this.resourceLayoutService.listModelOnlyResourcePaths(model),
    ]
      .flatMap((resourcePath) => this.resourceLayoutService.listWrittenModels(resourcePath, model))
      .filter(({ name }) => fixedNames.includes(name))
      .map(({ name, specPointer }) =>
        toUnwritableShape(
          UnwritableShapeKind.clientMemberCollision,
          specPointer,
          `model ${name}: ${name} ${toNamespaceCollisionText(name)}`,
        ),
      );
    return [...resourceShapes, ...modelShapes];
  }

  /**
   * Names the members of `Base<Client>` for this client: every client's, and the token replay's
   * when it has an OAuth2 client-credentials scheme (an `oauth2` scheme with a token URL), the only
   * client that writes it (task 44 review I1).
   */
  private listBaseMemberNames(model: ISdkModel): readonly string[] {
    const hasClientCredentialsScheme = model.client.securitySchemes.some(isClientCredentialsScheme);
    return hasClientCredentialsScheme
      ? [...clientMemberNames, ...tokenReplayMemberNames]
      : clientMemberNames;
  }

  /** Names the helper of each scheme the auth writer writes one for: every scheme but digest. */
  private listHelperNames(model: ISdkModel): string[] {
    return this.listHelperSchemes(model).map(({ name }) =>
      this.typeScriptNamingService.toAuthHelperName(name, model.casing),
    );
  }

  /** The schemes the auth writer writes a helper for, in model order. */
  private listHelperSchemes(model: ISdkModel): readonly ISecuritySchemeModel[] {
    return model.client.securitySchemes.filter(({ kind }) => kind !== SecuritySchemeKind.digest);
  }

  /**
   * Lists each scheme whose helper is named like a base member or like an earlier scheme's helper,
   * such as `key` and `key_auth`, which both write `keyAuth`.
   */
  private listHelperShapes(model: ISdkModel, helperNames: readonly string[]): IUnwritableShape[] {
    const baseMemberNames = this.listBaseMemberNames(model);
    return this.listHelperSchemes(model).flatMap((scheme, index) => {
      const helperName = helperNames[index] ?? '';
      const isTaken =
        baseMemberNames.includes(helperName) || helperNames.indexOf(helperName) < index;
      return isTaken
        ? [
            toUnwritableShape(
              UnwritableShapeKind.clientMemberCollision,
              scheme.specPointer,
              `security scheme ${scheme.name}: ${helperName} ${collisionText}`,
            ),
          ]
        : [];
    });
  }

  /**
   * Lists each option whose field is named like a base member or a scheme helper, or like a name
   * the constructor already takes (`environment`, `opts`).
   */
  private listOptionShapes(
    model: ISdkModel,
    baseMemberNames: readonly string[],
  ): IUnwritableShape[] {
    return model.client.options.flatMap((option) => {
      const optionName = this.typeScriptNamingService.toOptionName(option, model.casing);
      const isBaseMember = baseMemberNames.includes(optionName);
      if (!isBaseMember && !constructorOptionNames.includes(optionName)) {
        return [];
      }
      const takenText = isBaseMember ? collisionText : constructorCollisionText;
      return [
        toUnwritableShape(
          UnwritableShapeKind.clientMemberCollision,
          null,
          `option ${option.name}: ${optionName} ${takenText}`,
          `client_settings.opts.${option.name}`,
        ),
      ];
    });
  }

  /**
   * Lists each top-level resource whose property is a base member, such as `fetch` or `request`,
   * which it would replace or clash with.
   */
  private listResourceShapes(
    model: ISdkModel,
    baseMemberNames: readonly string[],
  ): IUnwritableShape[] {
    return this.resourceLayoutService
      .listWrittenResources(model)
      .flatMap(({ names, propertyPath }) =>
        names.length === 1 && baseMemberNames.includes(propertyPath.join('.'))
          ? [
              toUnwritableShape(
                UnwritableShapeKind.clientMemberCollision,
                null,
                `resource ${names.join('.')}: ${propertyPath.join('.')} ${collisionText}`,
                `resources.${names.join('.')}`,
              ),
            ]
          : [],
      );
  }

  /** Lists each `$client` method named like a base member, an option or a resource property. */
  private listMethodShapes(
    model: ISdkModel,
    baseMemberNames: readonly string[],
  ): IUnwritableShape[] {
    const { client, casing } = model;
    const takenNames = [
      ...baseMemberNames,
      ...client.options.map((option) => this.typeScriptNamingService.toOptionName(option, casing)),
      ...this.resourceLayoutService
        .listWrittenResources(model)
        .flatMap(({ propertyPath }) => (propertyPath.length === 1 ? propertyPath : [])),
    ];
    return this.resourceLayoutService.listWrittenMethods(client.methods).flatMap((method) => {
      const methodName = this.typeScriptNamingService.toCamelCase(method.name, casing);
      return takenNames.includes(methodName)
        ? [
            toUnwritableShape(
              UnwritableShapeKind.clientMemberCollision,
              method.specPointer,
              `method client.${method.name}: ${methodName} ${collisionText}`,
            ),
          ]
        : [];
    });
  }
}
