import { isDeepStrictEqual } from 'node:util';

import type { IInitResource, InitYamlEmitterService } from '@stainlex/bootstrap';
import {
  isJsonArray,
  isJsonObject,
  type IMethodConfig,
  type JsonValue,
  type KeyPathService,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { ISourceEntry, YamlEditService, YamlSourceService } from '@stainlex/source-positions';

import { unspecifiedEndpointsKey } from '../constants/annotation-config-targets.constant.js';
import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IGuessPruneContext } from '../interfaces/i-guess-prune-context.js';
import type { IImportMergeFinding } from '../interfaces/i-import-merge-finding.js';
import type { IImportedConfigMergeRequest } from '../interfaces/i-imported-config-merge-request.js';

/** The config sections the resource tree lives under; a `methods` map holds one method per key. */
const resourcesKey = 'resources';
const methodsKey = 'methods';
const subresourcesKey = 'subresources';
/** Joins key segments into one map key; no YAML key the emitter writes holds a NUL. */
const keySeparator = '\u0000';

/**
 * Lays an import source's mapped keys over the F9 bootstrap guess for the same spec, and prints the
 * result as `stainlex.yml` (M19 design §4.2 step 3, §4.3).
 *
 * @remarks
 * - A mapped fragment replaces whatever the guess holds at its key path, as a whole, so an adapter
 *   decides the grain: `['targets']` replaces every guessed target, `['organization', 'name']` only
 *   the name. Two mapped fragments at related keys (one on, above or below the other) with different
 *   values keep the first and raise `Import/PartialMapping`, as the annotation engine does.
 * - A guessed method whose endpoint the source binds (as a method or in `unspecified_endpoints`) is
 *   left out, and a guessed resource left empty with it, so no endpoint is bound twice and a skip is
 *   never undone: the guess fills only what the source never named.
 * - The guess is printed through `InitYamlEmitterService.build` and the repo's one YAML writer, so
 *   it keeps the shared field order; a key the guess does not hold is added after its siblings.
 * - A rule comment is kept unless a mapped key sits on, above or below it, or it sat on a guessed
 *   key left out. One `Import/Guessed` Note lists every guessed key that survives untouched,
 *   top-most first, descending into a block only where a mapped key sits inside it, so the user can
 *   check every guessed key. It also names each guessed endpoint a mapped key replaced without
 *   binding it elsewhere.
 */
export class ImportedConfigMergeService {
  /**
   * @param initYamlEmitterService - builds the guessed config and its rule comments.
   * @param yamlEditService - prints the guess and writes the mapped keys over it.
   * @param yamlSourceService - reads the printed guess back into its keys, for the Note.
   * @param keyPathService - spells a key path in the Note as every other config finding does.
   */
  public constructor(
    private readonly initYamlEmitterService: InitYamlEmitterService,
    private readonly yamlEditService: YamlEditService,
    private readonly yamlSourceService: YamlSourceService,
    private readonly keyPathService: KeyPathService,
  ) {}

  /**
   * Merges and prints.
   *
   * @param request - the guess, the mapped fragments and the spec the guess was made from.
   * @param collector - receives the `Import/Guessed` Note and any conflict between mapped fragments.
   * @returns the whole `stainlex.yml`, LF; the same request always gives the same bytes (P3).
   */
  public merge(request: IImportedConfigMergeRequest, collector: DiagnosticCollector): string {
    const { config, ruleComments } = this.initYamlEmitterService.build(request.guess);
    const fragments = this.keepFirstOfRelated(request, collector);
    const context: IGuessPruneContext = {
      mappedEndpoints: new Set(
        fragments.flatMap(({ keyPath, value }) => this.listBoundEndpoints(keyPath, value)),
      ),
      mappedPaths: fragments.map(({ keyPath }) => keyPath),
      droppedPaths: [],
      unboundEndpoints: [],
    };
    const resources = this.pruneResources(config.resources, [resourcesKey], context);
    const keptComments = ruleComments.filter(
      ({ segments }) =>
        !context.mappedPaths.some((path) => this.isRelated(segments, path)) &&
        !context.droppedPaths.some((path) => this.isWithin(segments, path)),
    );
    const guessText = this.yamlEditService.stringify({ ...config, resources }, keptComments);
    this.reportGuessedKeys(guessText, context, request.specPath, collector);
    return this.yamlEditService.setEachIn(
      guessText,
      fragments.map(({ keyPath, value }) => ({ segments: keyPath, value })),
    );
  }

  /** The mapped fragments, each one at a key related to an earlier one's dropped (and reported) unless equal. */
  private keepFirstOfRelated(
    request: IImportedConfigMergeRequest,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const kept: IConfigFragment[] = [];
    for (const fragment of request.mappedFragments) {
      const earlier = kept.find(({ keyPath }) => this.isRelated(keyPath, fragment.keyPath));
      if (earlier === undefined) {
        kept.push(fragment);
      } else if (
        earlier.keyPath.length !== fragment.keyPath.length ||
        !isDeepStrictEqual(earlier.value, fragment.value)
      ) {
        const later = this.keyPathService.format(fragment.keyPath);
        this.raise(collector, request.specPath, {
          code: importDiagnosticCodes.partialMapping,
          severity: DiagnosticSeverity.warning,
          message: `Two mapped values set related keys, ${this.keyPathService.format(earlier.keyPath)} and ${later}; the first is kept and ${later} is not written.`,
          fix: `Set ${later} in stainlex.yml by hand if the source meant it.`,
        });
      }
    }
    return kept;
  }

  /**
   * The endpoints a mapped fragment binds: every method under a `methods` map inside `resources`,
   * and every entry of `unspecified_endpoints`.
   *
   * @param keyPath - where the value sits.
   * @param value - the fragment's value, or a part of it.
   */
  private listBoundEndpoints(keyPath: readonly string[], value: JsonValue): readonly string[] {
    if (keyPath.length === 1 && keyPath[0] === unspecifiedEndpointsKey) {
      return (isJsonArray(value) ? value : [value]).filter((entry) => typeof entry === 'string');
    }
    return this.listMethodEndpoints(keyPath, value);
  }

  /** The endpoints of the methods under a `methods` map inside `resources`, in a value. */
  private listMethodEndpoints(keyPath: readonly string[], value: JsonValue): readonly string[] {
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
      this.listMethodEndpoints([...keyPath, key], child),
    );
  }

  /** The guessed resources without the methods the source binds; a resource left empty is left out. */
  private pruneResources(
    resources: ReadonlyMap<string, IInitResource>,
    ownerPath: readonly string[],
    context: IGuessPruneContext,
  ): ReadonlyMap<string, IInitResource> {
    const kept = new Map<string, IInitResource>();
    for (const [name, resource] of resources) {
      const path = [...ownerPath, name];
      const pruned = this.pruneResource(resource, path, context);
      if (pruned === null) {
        context.droppedPaths.push(path);
      } else {
        kept.set(name, pruned);
      }
    }
    return kept;
  }

  /** One resource without its bound methods, or `null` when nothing is left in it. */
  private pruneResource(
    resource: IInitResource,
    path: readonly string[],
    context: IGuessPruneContext,
  ): IInitResource | null {
    const methods = this.pruneMethods(resource, path, context);
    const subresources = this.pruneResources(
      resource.subresources ?? new Map<string, IInitResource>(),
      [...path, subresourcesKey],
      context,
    );
    const pruned: IInitResource = {
      ...(resource.models === undefined ? {} : { models: resource.models }),
      ...(methods.size > 0 ? { methods } : {}),
      ...(subresources.size > 0 ? { subresources } : {}),
    };
    return Object.keys(pruned).length === 0 ? null : pruned;
  }

  /**
   * A resource's methods without those the source binds. A kept method under a mapped key, whose
   * endpoint the source does not bind, is recorded as unbound: the mapped key replaces it.
   */
  private pruneMethods(
    resource: IInitResource,
    path: readonly string[],
    context: IGuessPruneContext,
  ): ReadonlyMap<string, string | IMethodConfig> {
    const methods = new Map<string, string | IMethodConfig>();
    for (const [name, method] of resource.methods ?? []) {
      const methodPath = [...path, methodsKey, name];
      const endpoint = typeof method === 'string' ? method : method.endpoint;
      if (endpoint !== undefined && context.mappedEndpoints.has(endpoint)) {
        context.droppedPaths.push(methodPath);
        continue;
      }
      if (
        endpoint !== undefined &&
        context.mappedPaths.some((mapped) => this.isWithin(methodPath, mapped))
      ) {
        context.unboundEndpoints.push(endpoint);
      }
      methods.set(name, method);
    }
    return methods;
  }

  /** Whether one key path is the other, or lies above or below it. */
  private isRelated(left: readonly string[], right: readonly string[]): boolean {
    const length = Math.min(left.length, right.length);
    return left.slice(0, length).every((segment, index) => segment === right[index]);
  }

  /** Whether a key path is the other, or lies below it. */
  private isWithin(path: readonly string[], ancestor: readonly string[]): boolean {
    return path.length >= ancestor.length && this.isRelated(path, ancestor);
  }

  /**
   * The printed guess's keys that no mapped key touches, top-most first: a key is listed whole
   * unless a mapped key sits strictly inside it, and then its untouched children are listed.
   */
  private listGuessedKeys(
    guessText: string,
    mappedPaths: ReadonlyArray<readonly string[]>,
  ): string[] {
    const { entries } = this.yamlSourceService.parse(
      'stainlex.yml',
      new TextEncoder().encode(guessText),
    );
    const children = new Map<string, ISourceEntry[]>();
    for (const entry of entries) {
      const parentKey = entry.segments.slice(0, -1).join(keySeparator);
      children.set(parentKey, [...(children.get(parentKey) ?? []), entry]);
    }
    const sequenceKeys = new Set(
      entries
        .filter(({ isSequenceItem }) => isSequenceItem)
        .map(({ segments }) => segments.join(keySeparator)),
    );
    const listed: string[] = [];
    const visit = (parent: readonly string[]): void => {
      for (const entry of children.get(parent.join(keySeparator)) ?? []) {
        const { segments } = entry;
        if (
          mappedPaths.some(
            (mapped) => mapped.length > segments.length && this.isWithin(mapped, segments),
          )
        ) {
          visit(segments);
        } else if (!mappedPaths.some((mapped) => this.isWithin(segments, mapped))) {
          listed.push(this.formatEntry(segments, sequenceKeys));
        }
      }
    };
    visit([]);
    return listed;
  }

  /** A printed key's path, each sequence index spelled `[n]`. */
  private formatEntry(segments: readonly string[], sequenceKeys: ReadonlySet<string>): string {
    const tokens = segments.map((segment, index) =>
      this.keyPathService.toToken(
        segment,
        sequenceKeys.has(segments.slice(0, index + 1).join(keySeparator)),
      ),
    );
    return this.keyPathService.format(tokens);
  }

  /** Raises the one `Import/Guessed` Note, when the guess supplied any key or lost an endpoint. */
  private reportGuessedKeys(
    guessText: string,
    context: IGuessPruneContext,
    specPath: string,
    collector: DiagnosticCollector,
  ): void {
    const keyPaths = this.listGuessedKeys(guessText, context.mappedPaths);
    if (keyPaths.length === 0 && context.unboundEndpoints.length === 0) {
      return;
    }
    const unbound =
      context.unboundEndpoints.length === 0
        ? ''
        : ` The source's keys replace guessed methods and leave these endpoints unbound: ${context.unboundEndpoints.join(', ')}.`;
    this.raise(collector, specPath, {
      code: importDiagnosticCodes.guessed,
      severity: DiagnosticSeverity.note,
      message: `The import filled ${String(keyPaths.length)} keys from the spec, which the source does not set: ${keyPaths.join(', ')}.${unbound}`,
      fix: 'Check each guessed key in stainlex.yml; the `# init:` comment above a guessed block names the rule that guessed it.',
    });
  }

  /** Adds one finding located at the top of the spec the guess was made from. */
  private raise(
    collector: DiagnosticCollector,
    specPath: string,
    finding: IImportMergeFinding,
  ): void {
    collector.add({
      ...finding,
      location: {
        spec: { file: specPath, line: 1, column: 1, jsonPointer: '' },
        config: null,
        surface: null,
      },
      target: null,
      detail:
        'Owner: F46. Reason: the import lays the source keys over the spec bootstrap (F9, M19 design §4.2).',
    });
  }
}
