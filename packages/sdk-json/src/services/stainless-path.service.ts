import { clientResourceName } from '@stainlex/sdk-model';

/**
 * Writes the paths SDKJSON keys every node by: `(resource) a.b`, `(resource) a.b > (method) m` and
 * `(resource) a.b > (model) x` (F45, D172, E-16).
 *
 * @remarks
 * docs-ui parses them with `StainlessPathPattern` (docs-platform
 * `packages/docs-ui/src/routing.ts:61-62@5ae2b1f`) and keys `snippets`, `snippetResponses` and `decls`
 * by them (`contexts/docs.tsx:43-47`). A name holds no whitespace, as the pattern requires: config
 * names are identifiers. A `$client` method's resource is `$client`, as the config writes it
 * (UNCONFIRMED: Stainless's path for a client method).
 */
export class StainlessPathService {
  /**
   * Writes a resource's path.
   *
   * @param resourcePath - the resource names from the client down; empty for `$client`.
   * @returns the path, such as `(resource) accounts.cards`.
   */
  toResourcePath(resourcePath: readonly string[]): string {
    const names = resourcePath.length === 0 ? [clientResourceName] : resourcePath;
    return `(resource) ${names.join('.')}`;
  }

  /**
   * Writes a method's path.
   *
   * @param resourcePath - the resource names from the client down; empty for `$client`.
   * @param methodName - the method's config name.
   * @returns the path, such as `(resource) accounts > (method) create`.
   */
  toMethodPath(resourcePath: readonly string[], methodName: string): string {
    return `${this.toResourcePath(resourcePath)} > (method) ${methodName}`;
  }

  /**
   * Writes a model's path.
   *
   * @param resourcePath - the names of the resource that declares it, such as `['$shared']`.
   * @param modelName - the model's SDKJSON name.
   * @returns the path, such as `(resource) $shared > (model) error_body`.
   */
  toModelPath(resourcePath: readonly string[], modelName: string): string {
    return `${this.toResourcePath(resourcePath)} > (model) ${modelName}`;
  }
}
