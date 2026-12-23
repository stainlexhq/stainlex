import { isDeepStrictEqual } from 'node:util';

import type {
  IJsonObject,
  IMatchesSchemaTargetConfig,
  ITransformArgsConfig,
  JsonValue,
} from '@stainlex/config';
import { JSONPath } from 'jsonpath-plus';

import { TransformFailureKind } from '../enums/transform-failure-kind.enum.js';
import { TransformFailedException } from '../exceptions/transform-failed.exception.js';
import type { SpecPointerService } from './spec-pointer.service.js';

/** A path token that selects by pattern rather than naming one key, so it cannot be created. */
const patternToken = /^(?:\*|\.\.|[?(^~@$])|[:,]/u;

/**
 * Turns the JSONPath-Plus expressions of a transform into the RFC 6901 pointers of the nodes they
 * select (F5).
 *
 * @remarks
 * Every expression is evaluated by JSONPath-Plus itself, so the dialect is exactly the one
 * existing configs were written against: bracket keys, wildcards, recursive descent, indices and
 * filters. Configs come from untrusted pull requests, so filters always run under
 * `eval: 'safe'`, the sandbox the CVE-2024-21534 and CVE-2025-1302 fixes harden; a filter it
 * refuses, or an expression it cannot parse, is a `noMatch` failure of the entry, never a fault
 * of stainlex.
 */
export class TransformTargetService {
  /**
   * @param specPointerService - writes and reads the pointers JSONPath-Plus does not produce.
   */
  constructor(private readonly specPointerService: SpecPointerService) {}

  /**
   * Resolves a target to the nodes it selects.
   *
   * @param document - the document the target is evaluated against.
   * @param target - one expression, or a list of expressions and schema matches; absent selects
   *   nothing.
   * @returns each selected node's pointer, in selection order, each listed once. A list target
   *   concatenates its items in order.
   * @throws TransformFailedException when an expression cannot be evaluated, or a schema match's
   *   template matches no node.
   */
  resolvePointers(document: IJsonObject, target: ITransformArgsConfig['target']): string[] {
    if (target === undefined) {
      return [];
    }
    const items = typeof target === 'string' ? [target] : target;
    const pointers = items.flatMap((item) =>
      typeof item === 'string'
        ? this.evaluate(document, item)
        : this.resolveSchemaMatches(document, item),
    );
    return [...new Set(pointers)];
  }

  /**
   * Selects the nodes one JSONPath expression matches, for a config value outside the transforms.
   *
   * @param document - the document the expression is evaluated against.
   * @param path - the expression, for example `$.components.schemas.Account`.
   * @returns each matched node's pointer, in match order; `null` when the expression cannot be
   *   evaluated, which the caller reports in its own terms.
   */
  selectPointers(document: IJsonObject, path: string): string[] | null {
    try {
      return this.evaluate(document, path);
    } catch (error) {
      if (error instanceof TransformFailedException) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Resolves the `from` of `copy` or `move`, which must select exactly one node.
   *
   * @param document - the document the expression is evaluated against.
   * @param from - the expression.
   * @returns the one node's pointer.
   * @throws TransformFailedException when it selects no node or several, or cannot be evaluated.
   */
  resolveSource(document: IJsonObject, from: string | undefined): string {
    const pointers = from === undefined ? [] : this.evaluate(document, from);
    const [pointer] = pointers;
    if (pointer === undefined) {
      throw new TransformFailedException(
        TransformFailureKind.noMatch,
        `from ${from ?? '(missing)'} did not match any node`,
      );
    }
    if (pointers.length > 1) {
      throw new TransformFailedException(
        TransformFailureKind.notSingleMatch,
        `from ${from ?? ''} matched ${String(pointers.length)} nodes, and must match exactly one`,
      );
    }
    return pointer;
  }

  /**
   * Resolves the destinations of `copy` or `move`. A destination that exists is overwritten; one
   * that does not is created under each node its parent expression selects.
   *
   * @param document - the document the expressions are evaluated against.
   * @param to - one expression or a list.
   * @returns each destination's pointer, in order, each listed once.
   * @throws TransformFailedException when a destination neither exists nor has a parent to be
   *   created under, or an expression cannot be evaluated.
   */
  resolveDestinations(document: IJsonObject, to: ITransformArgsConfig['to']): string[] {
    const paths = typeof to === 'string' ? [to] : (to ?? []);
    const pointers = paths.flatMap((path) => this.resolveDestination(document, path));
    if (pointers.length === 0) {
      throw new TransformFailedException(TransformFailureKind.noMatch, 'the entry has no to');
    }
    return [...new Set(pointers)];
  }

  private resolveDestination(document: IJsonObject, path: string): string[] {
    const existing = this.evaluate(document, path);
    const tokens = this.toTokens(path);
    const name = tokens.at(-1);
    if (existing.length > 0 || name === undefined || tokens.length < 2 || patternToken.test(name)) {
      return existing;
    }
    const parents = this.evaluate(document, tokens.slice(0, -1));
    if (parents.length === 0) {
      throw new TransformFailedException(
        TransformFailureKind.noMatch,
        `to ${path} did not match any node, and neither did its parent`,
      );
    }
    const escaped = this.specPointerService.format([name]);
    return parents.map((parent) => `${parent}${escaped}`);
  }

  private resolveSchemaMatches(
    document: IJsonObject,
    { matches_schema: templatePath, ignore }: IMatchesSchemaTargetConfig,
  ): string[] {
    const [templatePointer] =
      templatePath === undefined ? [] : this.evaluate(document, templatePath);
    const template =
      templatePointer === undefined
        ? undefined
        : this.specPointerService.readAt(document, templatePointer);
    if (template === undefined) {
      throw new TransformFailedException(
        TransformFailureKind.noMatch,
        `matches_schema ${templatePath ?? '(missing)'} did not match any node`,
      );
    }
    const ignored = new Set(
      this.resolvePointers(document, typeof ignore === 'string' ? ignore : (ignore ?? [])),
    );
    return this.collectEqualNodes(document, template, []).filter(
      (pointer) => !ignored.has(pointer),
    );
  }

  /** Lists every object node deep-equal to the template, depth first in document order. */
  private collectEqualNodes(
    node: JsonValue,
    template: JsonValue,
    segments: readonly string[],
  ): string[] {
    if (typeof node !== 'object' || node === null) {
      return [];
    }
    if (isDeepStrictEqual(node, template)) {
      return [this.specPointerService.format(segments)];
    }
    return Object.entries(node).flatMap(([key, child]) =>
      this.collectEqualNodes(child, template, [...segments, key]),
    );
  }

  private evaluate(document: IJsonObject, path: string | readonly string[]): string[] {
    let pointers: unknown;
    try {
      pointers = JSONPath({
        path: typeof path === 'string' ? path : [...path],
        json: document,
        resultType: 'pointer',
        eval: 'safe',
        wrap: true,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new TransformFailedException(
        TransformFailureKind.noMatch,
        `the JSONPath ${typeof path === 'string' ? path : path.join('.')} cannot be evaluated: ${reason}`,
      );
    }
    return Array.isArray(pointers)
      ? pointers.filter((pointer): pointer is string => typeof pointer === 'string')
      : [];
  }

  private toTokens(path: string): readonly string[] {
    try {
      return [...JSONPath.toPathArray(path)];
    } catch {
      return [];
    }
  }

  /**
   * Resolves a target whose every item must match, as `update`, `append` and `merge` need.
   *
   * @param document - the document the target is evaluated against.
   * @param args - the entry's arguments.
   * @returns the pointers it selects, each once.
   * @throws TransformFailedException when the entry has no target, an item matches nothing, or a
   *   match is the document root.
   */
  requireTargets(document: IJsonObject, args: ITransformArgsConfig): string[] {
    const items = typeof args.target === 'string' ? [args.target] : (args.target ?? []);
    if (items.length === 0) {
      throw new TransformFailedException(TransformFailureKind.noMatch, 'the entry has no target');
    }
    const pointers = items.flatMap((item) => {
      const matched = this.resolvePointers(document, [item]);
      if (matched.length === 0) {
        throw new TransformFailedException(
          TransformFailureKind.noMatch,
          `the target ${JSON.stringify(item)} did not match any node`,
        );
      }
      return matched;
    });
    pointers.forEach((pointer) => this.assertNotRoot(pointer));
    return [...new Set(pointers)];
  }

  /**
   * Resolves the one destination of `move`. A destination inside the source would be removed
   * with it, so the move would lose the node; a destination that contains the source would be
   * overwritten by the copy, and the removal would then delete from the copied content. Both fail
   * instead (UNCONFIRMED, D38).
   *
   * @param document - the document the destination is evaluated against.
   * @param args - the entry's arguments, whose `to` names the destination.
   * @param source - the pointer being moved.
   * @returns the one destination.
   * @throws TransformFailedException when `to` does not match exactly one node, or overlaps the
   *   source.
   */
  requireMoveDestination(
    document: IJsonObject,
    args: ITransformArgsConfig,
    source: string,
  ): string {
    const destinations = this.resolveDestinations(document, args.to);
    const [destination] = destinations;
    if (destination === undefined || destinations.length > 1) {
      throw new TransformFailedException(
        TransformFailureKind.notSingleMatch,
        `to ${JSON.stringify(args.to ?? null)} matched ${String(destinations.length)} nodes, and must match exactly one`,
      );
    }
    if (destination.startsWith(`${source}/`)) {
      throw new TransformFailedException(
        TransformFailureKind.notSingleMatch,
        `to ${destination} is inside from ${source}, so the move would remove what it moved`,
      );
    }
    if (source.startsWith(`${destination}/`)) {
      throw new TransformFailedException(
        TransformFailureKind.notSingleMatch,
        `to ${destination} contains from ${source}, so the move would overwrite what it moves from`,
      );
    }
    return destination;
  }

  /**
   * Refuses the document root, which no command may target.
   *
   * @param pointer - a pointer a command would write or remove.
   * @throws TransformFailedException when it is the root.
   */
  assertNotRoot(pointer: string): void {
    if (pointer === '') {
      throw new TransformFailedException(
        TransformFailureKind.rootNotUpdatable,
        'the target is the document root',
      );
    }
  }
}
