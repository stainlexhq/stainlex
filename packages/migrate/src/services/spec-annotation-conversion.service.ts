import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { IPointerPositionIndex } from '@stainlex/openapi';

import {
  clientResourceName,
  operationSlots,
  unspecifiedEndpointsKey,
} from '../constants/annotation-config-targets.constant.js';
import { AnnotationConfigKeyUndocumentedException } from '../exceptions/annotation-config-key-undocumented.exception.js';
import type { IAnnotatedNode } from '../interfaces/i-annotated-node.js';
import type { IAnnotationConversionRequest } from '../interfaces/i-annotation-conversion-request.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IOperationMethod } from '../interfaces/i-operation-method.js';
import type { IPlacedFragment } from '../interfaces/i-placed-fragment.js';
import type { ISpecAnnotationConversionParts } from '../interfaces/i-spec-annotation-conversion-parts.js';

/** The config keys a method sits under, and the key its endpoint is written at (F6). */
const resourcesKey = 'resources';
const subresourcesKey = 'subresources';
const methodsKey = 'methods';
const endpointKey = 'endpoint';
/** The method setting that leaves the method out of the SDK (F6). */
const skipSettingKey = 'skip';
/** The pattern a joined method key must match before its settings are checked one by one. */
const methodKeyPattern = 'resources.*.methods.*';

/**
 * Turns vendor spec annotations (`x-fern-*`, `x-speakeasy-*`, `x-readme`) into config fragments,
 * through a source's `IAnnotationRule` table, in one walk of the spec (M19 design §4.2, §7).
 *
 * @remarks
 * - The spec is read, never edited, and the foreign annotations are converted once, at import: the
 *   build never reads them again (D186).
 * - Each rule sees one extension's value. An operation's rules fill the operation slots
 *   (`operationSlots`); the engine joins them into one method key,
 *   `resources.<group>…methods.<name>`, bound to the operation's endpoint, with the method settings
 *   in it. An operation with a method name and no group goes on `$client` (F6). One with a group or
 *   settings but no name is not placed: `Import/PartialMapping`, and the bootstrap guess places it.
 *   A `skip` on such an operation is kept as its endpoint in `unspecified_endpoints` (F6), the one
 *   key that leaves an unnamed endpoint out of the SDK.
 * - Every fragment must land on a documented key (`annotationConfigTargets`): the target list is
 *   checked against the key-ownership table when the engine is built; every rule's declared
 *   `configKeys` against the targets at the start of `convert`, before the walk, so a bad rule fails
 *   whatever the spec holds; and each fragment against its rule's declaration and the targets when
 *   the rule returns it. Either failure is a stainlex bug and throws
 *   `AnnotationConfigKeyUndocumentedException` (exit `3`), so no rule invents a key.
 * - Conflicts and pagination schemes are joined by `AnnotationFragmentMergeService`; the shared
 *   field order is the guess's, applied when the fragments are laid over it (task 1511).
 */
export class SpecAnnotationConversionService {
  /**
   * @param parts - the walk, the fragment merge, the key-ownership registry, the key path matcher
   *   and the target list.
   * @throws AnnotationConfigKeyUndocumentedException when a target pattern names no documented key.
   */
  public constructor(private readonly parts: ISpecAnnotationConversionParts) {
    const { keyOwnershipRegistryService } = parts;
    for (const target of parts.configTargets) {
      const isDocumented =
        keyOwnershipRegistryService.ownerOf(target) !== null ||
        keyOwnershipRegistryService.hasDocumentedDescendants(target);
      if (!isDocumented) {
        throw new AnnotationConfigKeyUndocumentedException(target, 'The annotation target list');
      }
    }
  }

  /**
   * Converts every annotation the rules read.
   *
   * @param request - the spec, its positions and the source's rules.
   * @param collector - receives the `Import/*` findings the rules raise and each conflict.
   * @returns the fragments to lay over the bootstrap guess, in walk order.
   * @throws AnnotationConfigKeyUndocumentedException when a rule writes a key outside the targets.
   */
  public convert(
    request: IAnnotationConversionRequest,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    this.parts.annotationRuleKeyService.assertDeclaredKeysDocumented(request.rules);
    const placed = this.parts.annotatedNodeWalkService
      .walk(request.document)
      .flatMap((node) => this.convertNode(node, request, collector));
    return this.parts.annotationFragmentMergeService.merge(placed, request.positions, collector);
  }

  /** One node's fragments, an operation's slots joined into its method, each checked. */
  private convertNode(
    node: IAnnotatedNode,
    request: IAnnotationConversionRequest,
    collector: DiagnosticCollector,
  ): readonly IPlacedFragment[] {
    const produced = request.rules
      .filter(
        (rule) => rule.placement === node.placement && Object.hasOwn(node.node, rule.extensionName),
      )
      .flatMap((rule) => this.applyRule(rule, node, collector));
    const fragments =
      node.endpoint === null
        ? produced
        : this.joinOperation(node, produced, request.positions, collector);
    return fragments.map((fragment) => {
      this.assertDocumented(fragment, node.pointer);
      return { fragment, pointer: node.pointer };
    });
  }

  /** One rule on one node. */
  private applyRule(
    rule: IAnnotationRule,
    node: IAnnotatedNode,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const value = node.node[rule.extensionName];
    const fragments = value === undefined ? [] : rule.convert(value, node.pointer, collector);
    for (const fragment of fragments) {
      this.parts.annotationRuleKeyService.assertWithinDeclaredKeys(rule, fragment, node.pointer);
    }
    return fragments;
  }

  /** An operation's fragments with its slots joined into one method fragment. */
  private joinOperation(
    node: IAnnotatedNode,
    produced: readonly IConfigFragment[],
    positions: IPointerPositionIndex,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const endpoint = node.endpoint ?? '';
    const method: IOperationMethod = { resourceNames: null, methodName: null, settings: new Map() };
    const configFragments = produced.filter((fragment) => !this.fillSlot(fragment, method));
    if (method.methodName !== null) {
      return [this.toMethodFragment(endpoint, method.methodName, method), ...configFragments];
    }
    const isSkipped = method.settings.get(skipSettingKey) === true;
    this.reportUnplacedMethod(node, method, positions, collector);
    return isSkipped
      ? [{ keyPath: [unspecifiedEndpointsKey], value: [endpoint] }, ...configFragments]
      : configFragments;
  }

  /**
   * Reports what an operation with no method name loses: its group and every setting, except a
   * `skip`, which lands in `unspecified_endpoints` (F6) and makes the group moot.
   */
  private reportUnplacedMethod(
    node: IAnnotatedNode,
    method: IOperationMethod,
    positions: IPointerPositionIndex,
    collector: DiagnosticCollector,
  ): void {
    const isSkipped = method.settings.get(skipSettingKey) === true;
    const lostSettings = [...method.settings.keys()].filter(
      (key) => !(isSkipped && key === skipSettingKey),
    );
    const isGroupLost = !isSkipped && method.resourceNames !== null;
    if (lostSettings.length === 0 && !isGroupLost) {
      return;
    }
    const settingNames = lostSettings.length === 0 ? 'none' : lostSettings.join(', ');
    this.parts.annotationFragmentMergeService.reportPartialMapping(
      node.pointer,
      positions,
      `The annotations on ${node.endpoint ?? node.pointer} name no method, so the method is not placed from them and its settings (${settingNames}) are not carried; the spec bootstrap places it.`,
      collector,
    );
  }

  /** Records a slot fragment on the method; `false` for a fragment that is config. */
  private fillSlot(fragment: IConfigFragment, method: IOperationMethod): boolean {
    const [slot] = fragment.keyPath;
    if (slot === operationSlots.method) {
      return this.fillSetting(fragment, method);
    }
    if (slot === operationSlots.resource) {
      method.resourceNames ??= this.toNames(fragment.value);
      return true;
    }
    if (slot === operationSlots.methodName) {
      method.methodName ??= typeof fragment.value === 'string' ? fragment.value : null;
      return true;
    }
    return false;
  }

  /**
   * Records a method setting, `['$method', <key>]`; `false` for any other depth, which then fails
   * the key check as an undocumented key. Two rules that set one object setting (`mcp`: a tool name
   * and a description) are joined, the later key winning, so neither is lost.
   */
  private fillSetting(fragment: IConfigFragment, method: IOperationMethod): boolean {
    const [, setting] = fragment.keyPath;
    if (setting === undefined || fragment.keyPath.length !== 2) {
      return false;
    }
    const earlier = method.settings.get(setting);
    const { value } = fragment;
    method.settings.set(
      setting,
      earlier !== undefined && isJsonObject(earlier) && isJsonObject(value)
        ? { ...earlier, ...value }
        : value,
    );
    return true;
  }

  /** A group value as resource names: one name, or a list from the top resource down. */
  private toNames(value: JsonValue): readonly string[] | null {
    const names = isJsonArray(value) ? value : [value];
    const isNameList =
      names.length > 0 && names.every((name) => typeof name === 'string' && name !== '');
    return isNameList ? names.map(String) : null;
  }

  /** `resources.<group>…methods.<name>`: the endpoint, or the object form when it has settings. */
  private toMethodFragment(
    endpoint: string,
    methodName: string,
    method: IOperationMethod,
  ): IConfigFragment {
    const resourcePath = (method.resourceNames ?? [clientResourceName]).flatMap((name, index) =>
      index === 0 ? [resourcesKey, name] : [subresourcesKey, name],
    );
    const value: JsonValue =
      method.settings.size === 0
        ? endpoint
        : { [endpointKey]: endpoint, ...Object.fromEntries(method.settings) };
    return { keyPath: [...resourcePath, methodsKey, methodName], value };
  }

  /**
   * Checks a fragment lands on a target, and a method's settings each on a documented key.
   *
   * @throws AnnotationConfigKeyUndocumentedException when one does not.
   */
  private assertDocumented(fragment: IConfigFragment, pointer: string): void {
    const { keyPath, value } = fragment;
    const keyPaths =
      this.parts.keyPathService.matches(methodKeyPattern, keyPath) && isJsonObject(value)
        ? this.listMethodSettingPaths(keyPath, value)
        : [keyPath];
    for (const path of keyPaths) {
      if (
        !this.parts.configTargets.some((target) => this.parts.keyPathService.matches(target, path))
      ) {
        throw new AnnotationConfigKeyUndocumentedException(
          this.parts.keyPathService.format(path),
          `The annotation rule at ${pointer === '' ? '/' : pointer}`,
        );
      }
    }
  }

  /** The method key itself and one key per setting, the endpoint being part of the method form. */
  private listMethodSettingPaths(
    keyPath: readonly string[],
    method: IJsonObject,
  ): ReadonlyArray<readonly string[]> {
    return [
      keyPath,
      ...Object.keys(method)
        .filter((key) => key !== endpointKey)
        .map((key) => [...keyPath, key]),
    ];
  }
}
