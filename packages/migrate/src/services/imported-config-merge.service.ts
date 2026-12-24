import type { IInitResource, InitYamlEmitterService } from '@stainlex/bootstrap';
import {
  isJsonObject,
  type IMethodConfig,
  type JsonValue,
  type KeyPathService,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IYamlComment, YamlEditService } from '@stainlex/source-positions';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IImportedConfigMergeRequest } from '../interfaces/i-imported-config-merge-request.js';

/** The config sections the resource tree lives under; a `methods` map holds one method per key. */
const resourcesKey = 'resources';
const methodsKey = 'methods';
const subresourcesKey = 'subresources';
/** Joins key segments into one set key; no YAML key the emitter writes holds a NUL. */
const keySeparator = '\u0000';

/**
 * Lays an import source's mapped keys over the F9 bootstrap guess for the same spec, and prints the
 * result as `stainlex.yml` (M19 design §4.2 step 3, §4.3).
 *
 * @remarks
 * - A mapped fragment replaces whatever the guess holds at its key path, as a whole, so an adapter
 *   decides the grain: `['targets']` replaces every guessed target, `['organization', 'name']` only
 *   the name.
 * - A guessed method whose endpoint a mapped fragment already binds is left out, and a guessed
 *   resource left empty with it, so no endpoint is bound twice: the guess fills only what the source
 *   never named.
 * - The guess is printed through `InitYamlEmitterService.build` and the repo's one YAML writer, so
 *   it keeps the shared field order; a key the guess does not hold is added after its siblings.
 * - A rule comment survives only on a block the guess supplied whole. Those blocks are listed once
 *   in one `Import/Guessed` Note, top-most block first, so the user can check every guessed key.
 */
export class ImportedConfigMergeService {
  /**
   * @param initYamlEmitterService - builds the guessed config and its rule comments.
   * @param yamlEditService - prints the guess and writes the mapped keys over it.
   * @param keyPathService - spells a key path in the Note as every other config finding does.
   */
  public constructor(
    private readonly initYamlEmitterService: InitYamlEmitterService,
    private readonly yamlEditService: YamlEditService,
    private readonly keyPathService: KeyPathService,
  ) {}

  /**
   * Merges and prints.
   *
   * @param request - the guess, the mapped fragments and the spec the guess was made from.
   * @param collector - receives the one `Import/Guessed` Note, when the guess supplied any block.
   * @returns the whole `stainlex.yml`, LF; the same request always gives the same bytes (P3).
   */
  public merge(request: IImportedConfigMergeRequest, collector: DiagnosticCollector): string {
    const { config, ruleComments } = this.initYamlEmitterService.build(request.guess);
    const mappedEndpoints = new Set(
      request.mappedFragments.flatMap(({ keyPath, value }) => this.listEndpoints(keyPath, value)),
    );
    const droppedPaths: Array<readonly string[]> = [];
    const resources = this.pruneResources(
      config.resources,
      [resourcesKey],
      mappedEndpoints,
      droppedPaths,
    );
    const touchedPaths = [
      ...request.mappedFragments.map(({ keyPath }) => keyPath),
      ...droppedPaths,
    ];
    const guessedComments = ruleComments.filter(
      ({ segments }) => !touchedPaths.some((path) => this.isRelated(segments, path)),
    );
    const guessText = this.yamlEditService.stringify({ ...config, resources }, guessedComments);
    this.reportGuessedKeys(guessedComments, request.specPath, collector);
    return this.yamlEditService.setEachIn(
      guessText,
      request.mappedFragments.map(({ keyPath, value }) => ({ segments: keyPath, value })),
    );
  }

  /**
   * The endpoints a mapped fragment binds: every method under a `methods` map inside `resources`.
   *
   * @param keyPath - where the value sits.
   * @param value - the fragment's value, or a part of it.
   */
  private listEndpoints(keyPath: readonly string[], value: JsonValue): readonly string[] {
    if (keyPath[0] !== resourcesKey) {
      return [];
    }
    if (keyPath.at(-2) === methodsKey) {
      const endpoint = isJsonObject(value) ? value.endpoint : value;
      return typeof endpoint === 'string' ? [endpoint] : [];
    }
    if (!isJsonObject(value)) {
      return [];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      this.listEndpoints([...keyPath, key], child),
    );
  }

  /**
   * The guessed resources without the methods a mapped fragment binds; `droppedPaths` receives the
   * key path of every method and resource left out.
   */
  private pruneResources(
    resources: ReadonlyMap<string, IInitResource>,
    ownerPath: readonly string[],
    mappedEndpoints: ReadonlySet<string>,
    droppedPaths: Array<readonly string[]>,
  ): ReadonlyMap<string, IInitResource> {
    const kept = new Map<string, IInitResource>();
    for (const [name, resource] of resources) {
      const path = [...ownerPath, name];
      const pruned = this.pruneResource(resource, path, mappedEndpoints, droppedPaths);
      if (pruned === null) {
        droppedPaths.push(path);
      } else {
        kept.set(name, pruned);
      }
    }
    return kept;
  }

  /** One resource without its mapped methods, or `null` when nothing is left in it. */
  private pruneResource(
    resource: IInitResource,
    path: readonly string[],
    mappedEndpoints: ReadonlySet<string>,
    droppedPaths: Array<readonly string[]>,
  ): IInitResource | null {
    const methods = this.pruneMethods(resource, path, mappedEndpoints, droppedPaths);
    const subresources = this.pruneResources(
      resource.subresources ?? new Map<string, IInitResource>(),
      [...path, subresourcesKey],
      mappedEndpoints,
      droppedPaths,
    );
    const pruned: IInitResource = {
      ...(resource.models === undefined ? {} : { models: resource.models }),
      ...(methods.size > 0 ? { methods } : {}),
      ...(subresources.size > 0 ? { subresources } : {}),
    };
    return Object.keys(pruned).length === 0 ? null : pruned;
  }

  /** A resource's methods without those a mapped fragment binds; each one left out goes to `droppedPaths`. */
  private pruneMethods(
    resource: IInitResource,
    path: readonly string[],
    mappedEndpoints: ReadonlySet<string>,
    droppedPaths: Array<readonly string[]>,
  ): ReadonlyMap<string, string | IMethodConfig> {
    const methods = new Map<string, string | IMethodConfig>();
    for (const [name, method] of resource.methods ?? []) {
      const endpoint = typeof method === 'string' ? method : method.endpoint;
      if (endpoint !== undefined && mappedEndpoints.has(endpoint)) {
        droppedPaths.push([...path, methodsKey, name]);
      } else {
        methods.set(name, method);
      }
    }
    return methods;
  }

  /** Whether one key path is the other, or lies above or below it. */
  private isRelated(left: readonly string[], right: readonly string[]): boolean {
    const length = Math.min(left.length, right.length);
    return left.slice(0, length).every((segment, index) => segment === right[index]);
  }

  /** Raises the one `Import/Guessed` Note, listing each guessed block once, top-most first. */
  private reportGuessedKeys(
    guessedComments: readonly IYamlComment[],
    specPath: string,
    collector: DiagnosticCollector,
  ): void {
    const guessedKeys = new Set(guessedComments.map(({ segments }) => segments.join(keySeparator)));
    const topMost = guessedComments.filter(({ segments }) =>
      segments.every(
        (_, index) => index === 0 || !guessedKeys.has(segments.slice(0, index).join(keySeparator)),
      ),
    );
    const keyPaths = [
      ...new Set(topMost.map(({ segments }) => this.keyPathService.format(segments))),
    ];
    if (keyPaths.length === 0) {
      return;
    }
    collector.add({
      code: importDiagnosticCodes.guessed,
      severity: DiagnosticSeverity.note,
      message: `The import filled ${String(keyPaths.length)} keys from the spec, which the source does not set: ${keyPaths.join(', ')}.`,
      location: {
        spec: { file: specPath, line: 1, column: 1, jsonPointer: '' },
        config: null,
        surface: null,
      },
      target: null,
      fix: 'Check each guessed key in stainlex.yml; the `# init:` comment above it names the rule that guessed it.',
      detail:
        'Owner: F46. Reason: the key comes from the spec bootstrap (F9), not from the import source.',
    });
  }
}
