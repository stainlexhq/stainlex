import {
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  isJsonValue,
  type JsonValue,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { SpecPointerService, TransformTargetService } from '@stainlex/openapi';
import type { IParsedYaml, ISourcePosition } from '@stainlex/source-positions';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import {
  overlayActionFields,
  overlayExtensionPrefix,
  overlayFilterSelector,
  overlayRecursiveDescent,
  overlayRootTarget,
  supportedOverlayVersion,
  translatableOverlayTarget,
} from '../constants/overlay-transform.constant.js';
import { OverlayTargetKind } from '../enums/overlay-target-kind.enum.js';
import type { IOverlayTranslationRequest } from '../interfaces/i-overlay-translation-request.js';
import type { RootMergeTransformService } from './root-merge-transform.service.js';

/** The overlay document's keys, and the transform commands its actions become (F5). */
const actionsKey = 'actions';
const versionKey = 'overlay';
const mergeCommand = 'merge';
const appendCommand = 'append';
const removeCommand = 'remove';

/**
 * Translates an OpenAPI Overlay 1.0 file into `openapi.transforms` entries (M19 design §4.2), for
 * the Fern, Speakeasy and Mintlify importers.
 *
 * @remarks
 * - Overlay 1.0.0 §4.4.3.1 (retrieved 2026-12-25): `remove: true` deletes the target, and `update`
 *   merges into an object target or appends one entry to an array target. So `remove` becomes F5
 *   `remove`; an `update` becomes `merge` when its target selects objects, and `append` with the
 *   entry wrapped in a one-item list when it selects arrays (F5's `append` spreads a list value, and
 *   Overlay appends the value whole). The target is evaluated against the spec as loaded, before any
 *   earlier action, through the same JSONPath-Plus the transforms use. An `update` of the root becomes
 *   transforms on the root's keys (`RootMergeTransformService`), as no transform may target the root.
 * - Each transform's `reason` names the file and the action index (and the action's `description`),
 *   so a later `Transform/*` finding leads back to the overlay. The spec is never edited.
 * - An action that cannot be expressed is Error `Import/UntranslatableOverlay`, naming the file, the
 *   index and why, and produces no transform (P1): a version other than 1.0.x; an action field
 *   Overlay 1.0 does not define; a target outside the subset both JSONPath dialects read alike
 *   (U-M19-2, UNCONFIRMED); `remove` on the root; an `update` whose target selects nothing, a
 *   scalar, or objects and arrays together; a non-object `update` on an object target.
 * - UNCONFIRMED: nested arrays inside a merged object. Overlay's recursive merge does not say what
 *   happens to them; F5 `merge` replaces them.
 * - UNCONFIRMED (U-M19-2): an Overlay `remove` whose target matches nothing; a transform whose
 *   target matches nothing stops the build as `Transform/Failed`, and no source says what Overlay
 *   1.0 tools do there.
 */
export class OverlayTransformService {
  /**
   * @param transformTargetService - evaluates an `update` target against the spec, as F5 does.
   * @param specPointerService - reads the nodes the target selects.
   * @param rootMergeTransformService - writes an `update` of the root as transforms on its keys.
   */
  public constructor(
    private readonly transformTargetService: TransformTargetService,
    private readonly specPointerService: SpecPointerService,
    private readonly rootMergeTransformService: RootMergeTransformService,
  ) {}

  /**
   * Translates every action.
   *
   * @param request - the parsed overlay, the path the reasons name, and the spec.
   * @param collector - receives one `Import/UntranslatableOverlay` per action left out.
   * @returns the transform entries, as plain config data in action order, ready to be the value of
   *   an `openapi.transforms` fragment; empty when no action translates.
   */
  public translate(
    request: IOverlayTranslationRequest,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    const { data } = request.overlay;
    const document = isJsonValue(data) && isJsonObject(data) ? data : null;
    const version = document?.[versionKey];
    const actions = document?.[actionsKey];
    if (typeof version !== 'string' || !supportedOverlayVersion.test(version)) {
      this.refuse(request, [], 'its `overlay` version is not 1.0.x', collector);
      return [];
    }
    if (!isJsonArray(actions)) {
      this.refuse(request, [], 'it has no `actions` list', collector);
      return [];
    }
    let root = request.spec;
    return actions.flatMap((action, index) => {
      const segments = [actionsKey, String(index)];
      const outcome = isJsonObject(action)
        ? this.translateAction(action, index, { ...request, spec: root })
        : 'the action is not an object';
      if (typeof outcome === 'string') {
        this.refuse(request, segments, outcome, collector);
        return [];
      }
      if (
        isJsonObject(action) &&
        action.target === overlayRootTarget &&
        isJsonObject(action.update)
      ) {
        root = this.rootMergeTransformService.merge(root, action.update);
      }
      return outcome;
    });
  }

  /** One action as its transforms (one, unless it updates the root), or why it cannot be any. */
  private translateAction(
    action: IJsonObject,
    index: number,
    request: IOverlayTranslationRequest,
  ): readonly IJsonObject[] | string {
    const { target, update } = action;
    const problem = this.describeActionProblem(action);
    if (problem !== null) {
      return problem;
    }
    if (typeof target !== 'string') {
      return 'the action has no string `target`';
    }
    const reason = this.buildReason(request.displayPath, index, action.description);
    if (action.remove === true) {
      return target === overlayRootTarget
        ? 'it removes the root, which a `remove` transform never does'
        : [{ command: removeCommand, reason, args: { target } }];
    }
    if (update === undefined) {
      return 'the action has neither `update` nor `remove: true`';
    }
    return this.translateUpdate(target, update, reason, request.spec);
  }

  /** An `update` as `merge` or `append`, by what its target selects in the spec. */
  private translateUpdate(
    target: string,
    update: JsonValue,
    reason: string,
    spec: IJsonObject,
  ): readonly IJsonObject[] | string {
    if (target === overlayRootTarget && isJsonObject(update)) {
      return this.rootMergeTransformService.split(spec, update, reason);
    }
    const kind = this.resolveTargetKind(spec, target);
    switch (kind) {
      case OverlayTargetKind.array:
        return [{ command: appendCommand, reason, args: { target, value: [update] } }];
      case OverlayTargetKind.object:
        return isJsonObject(update)
          ? [{ command: mergeCommand, reason, args: { target, value: update } }]
          : 'its `update` is not an object, and its target is an object, which Overlay merges into';
      case OverlayTargetKind.none:
        return `its target \`${target}\` selects nothing in the spec, so whether it appends or merges cannot be told`;
      case OverlayTargetKind.mixed:
        return `its target \`${target}\` selects a value that is neither all objects nor all arrays`;
    }
  }

  /** What the target selects in the spec. */
  private resolveTargetKind(spec: IJsonObject, target: string): OverlayTargetKind {
    const nodes = (this.transformTargetService.selectPointers(spec, target) ?? []).map((pointer) =>
      this.specPointerService.readAt(spec, pointer),
    );
    if (nodes.length === 0) {
      return OverlayTargetKind.none;
    }
    if (nodes.every((node) => isJsonArray(node))) {
      return OverlayTargetKind.array;
    }
    return nodes.every((node) => isJsonObject(node))
      ? OverlayTargetKind.object
      : OverlayTargetKind.mixed;
  }

  /** Why an action's fields or target cannot pass to a transform, or `null` when they can. */
  private describeActionProblem(action: IJsonObject): string | null {
    const unknownField = Object.keys(action).find(
      (key) => !overlayActionFields.includes(key) && !key.startsWith(overlayExtensionPrefix),
    );
    if (unknownField !== undefined) {
      return `it carries \`${unknownField}\`, which Overlay 1.0 does not define for an action`;
    }
    const { target } = action;
    return typeof target === 'string' ? this.describeTargetProblem(target) : null;
  }

  /** Why a target cannot pass to a transform unchanged, or `null` when it can (U-M19-2). */
  private describeTargetProblem(target: string): string | null {
    if (translatableOverlayTarget.test(target)) {
      return null;
    }
    if (overlayFilterSelector.test(target)) {
      return `its target \`${target}\` uses a filter, which RFC 9535 and JSONPath-Plus are not shown to read alike`;
    }
    if (target.includes(overlayRecursiveDescent)) {
      return `its target \`${target}\` uses recursive descent, which RFC 9535 and JSONPath-Plus are not shown to read alike`;
    }
    return `its target \`${target}\` uses a selector or a character outside what both JSONPath dialects are shown to read alike`;
  }

  /** `<file> action <n>`, then the action's description when it has one. */
  private buildReason(
    displayPath: string,
    index: number,
    description: JsonValue | undefined,
  ): string {
    const source = `${displayPath} action ${String(index)}`;
    return typeof description === 'string' && description !== ''
      ? `${source}: ${description}`
      : source;
  }

  /** Raises `Import/UntranslatableOverlay` at a node of the overlay. */
  private refuse(
    request: IOverlayTranslationRequest,
    segments: readonly string[],
    why: string,
    collector: DiagnosticCollector,
  ): void {
    const position = this.locate(request.overlay, segments);
    const subject =
      segments.length === 0
        ? request.displayPath
        : `${request.displayPath} action ${segments[1] ?? ''}`;
    collector.add({
      code: importDiagnosticCodes.untranslatableOverlay,
      severity: DiagnosticSeverity.error,
      message: `${subject} cannot become a transform: ${why}.`,
      location: {
        spec: null,
        config: { ...position, keyPath: segments.join('.') },
        surface: null,
      },
      target: null,
      fix: 'Write the edit as an `openapi.transforms` entry by hand, or apply the overlay to the spec before importing.',
      detail:
        'Owner: F46. Reason: OpenAPI Overlay 1.0 (https://spec.openapis.org/overlay/v1.0.0.html) to F5 transforms; U-M19-2.',
    });
  }

  /** The node's position, else the nearest parent's, else the file's first line. */
  private locate(overlay: IParsedYaml, segments: readonly string[]): ISourcePosition {
    for (let length = segments.length; length >= 0; length -= 1) {
      const position = overlay.positionOf(segments.slice(0, length));
      if (position !== null) {
        return position;
      }
    }
    return { file: overlay.entries[0]?.position.file ?? '', line: 1, column: 1 };
  }
}
