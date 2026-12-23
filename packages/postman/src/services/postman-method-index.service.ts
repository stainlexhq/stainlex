import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';

import type { IPostmanMethodEntry } from '../interfaces/i-postman-method-entry.js';
import { buildPostmanDiagnostic } from './postman-diagnostic.function.js';
import type { PostmanRequestMatchService } from './postman-request-match.service.js';

/**
 * Lists the SDK methods the collection holds (F49 design §3.2, PC-3).
 */
export class PostmanMethodIndexService {
  /**
   * @param requestMatchService - keys each method.
   */
  constructor(private readonly requestMatchService: PostmanRequestMatchService) {}

  /**
   * Lists the kept methods: resources depth first in config order, each resource's methods in config order, then the
   * client's own methods at the root.
   *
   * @param model - the SDK model.
   * @param enabledTargets - the targets the config enables (`config.targets` without `skip: true`).
   * @returns the entries in that order; a method with `document: false` or under a resource with it is dropped, and so
   *   is a method excluded from every enabled target. A resource marked `custom` is kept.
   */
  listKeptMethods(model: ISdkModel, enabledTargets: readonly string[]): IPostmanMethodEntry[] {
    return [
      ...this.listResourceEntries(model.resources, [], enabledTargets),
      ...model.client.methods.flatMap((method) =>
        this.isKept(method.isDocumented, method.excludedTargets, enabledTargets)
          ? [this.toEntry(method.name, method, [])]
          : [],
      ),
    ];
  }

  /**
   * Builds one Note for each WebSocket method of a resource; Postman v2.1 has no WebSocket request.
   *
   * @param model - the SDK model.
   * @returns the `Postman/MethodNotConverted` Notes, in walk order.
   */
  listWebSocketDiagnostics(model: ISdkModel): IDiagnostic[] {
    return this.listWebSocketPaths(model.resources, []).map((methodPath) =>
      buildPostmanDiagnostic(
        'Postman/MethodNotConverted',
        DiagnosticSeverity.note,
        `The WebSocket method ${methodPath} has no Postman request: Postman collections v2.1 hold none.`,
      ),
    );
  }

  /**
   * Lists the key of every method the model binds, before any drop rule, so a request for a hidden method is told from
   * one for an unconfigured endpoint.
   *
   * @param model - the SDK model.
   * @returns the keys of all resource and client methods.
   */
  listBoundKeys(model: ISdkModel): Set<string> {
    return new Set(
      [...this.listAllMethods(model.resources), ...model.client.methods].map((method) =>
        this.requestMatchService.toMethodKey(method),
      ),
    );
  }

  private listAllMethods(resources: readonly IResourceModel[]): IMethodModel[] {
    return resources.flatMap((resource) => [
      ...resource.methods,
      ...this.listAllMethods(resource.subresources),
    ]);
  }

  private listWebSocketPaths(
    resources: readonly IResourceModel[],
    parents: readonly string[],
  ): string[] {
    return resources
      .filter((resource) => resource.isDocumented)
      .flatMap((resource) => {
        const path = [...parents, resource.name];
        return [
          ...(resource.webSocketMethod === null
            ? []
            : [`${path.join('.')}.${resource.webSocketMethod.name}`]),
          ...this.listWebSocketPaths(resource.subresources, path),
        ];
      });
  }

  private listResourceEntries(
    resources: readonly IResourceModel[],
    parents: readonly string[],
    enabledTargets: readonly string[],
  ): IPostmanMethodEntry[] {
    return resources
      .filter((resource) => resource.isDocumented)
      .flatMap((resource) => {
        const folderPath = [...parents, resource.name];
        return [
          ...resource.methods
            .filter((method) =>
              this.isKept(method.isDocumented, method.excludedTargets, enabledTargets),
            )
            .map((method) =>
              this.toEntry(`${folderPath.join('.')}.${method.name}`, method, folderPath),
            ),
          ...this.listResourceEntries(resource.subresources, folderPath, enabledTargets),
        ];
      });
  }

  private toEntry(
    methodPath: string,
    method: IPostmanMethodEntry['method'],
    folderPath: readonly string[],
  ): IPostmanMethodEntry {
    return { methodPath, method, key: this.requestMatchService.toMethodKey(method), folderPath };
  }

  private isKept(
    isDocumented: boolean,
    excludedTargets: readonly string[],
    enabledTargets: readonly string[],
  ): boolean {
    const isExcludedEverywhere =
      enabledTargets.length > 0 &&
      enabledTargets.every((target) => excludedTargets.includes(target));
    return isDocumented && !isExcludedEverywhere;
  }
}
