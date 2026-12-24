import {
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  isJsonValue,
  type JsonValue,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IParsedYaml, ISourcePosition } from '@stainlex/source-positions';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import {
  overlayFilterSelector,
  overlayRecursiveDescent,
  translatableOverlayTarget,
} from '../constants/overlay-transform.constant.js';
import type { IOverlayTranslationRequest } from '../interfaces/i-overlay-translation-request.js';

/** The overlay document's key holding the actions, and the transform commands they become (F5). */
const actionsKey = 'actions';
const mergeCommand = 'merge';
const removeCommand = 'remove';

/**
 * Translates an OpenAPI Overlay 1.0 file into `openapi.transforms` entries (M19 design §4.2), for
 * the Fern, Speakeasy and Mintlify importers.
 *
 * @remarks
 * - `update` becomes `merge` and `remove: true` becomes `remove`, each in action order, with a
 *   `reason` naming the file and the action index (and the action's `description`, when it has one),
 *   so a later `Transform/*` finding leads back to the overlay.
 * - The spec is never edited: the overlay's effect is re-expressed as config the build applies.
 * - An action that cannot be expressed is Error `Import/UntranslatableOverlay`, naming the file,
 *   the index and why, and produces no transform (P1): a target outside the subset both JSONPath
 *   dialects read alike (U-M19-2, UNCONFIRMED), an `update` that is not an object (`merge` writes
 *   objects only; Overlay 1.0 appends a non-object to an array target), or an action with neither.
 * - UNCONFIRMED (U-M19-2): an Overlay action whose target matches nothing; a transform whose target
 *   matches nothing stops the build as `Transform/Failed`, and no source says what Overlay 1.0
 *   tools do there.
 */
export class OverlayTransformService {
  /**
   * Translates every action.
   *
   * @param request - the parsed overlay and the path the reasons name.
   * @param collector - receives one `Import/UntranslatableOverlay` per action left out.
   * @returns the transform entries, as plain config data in action order, ready to be the value of
   *   an `openapi.transforms` fragment; empty when no action translates.
   */
  public translate(
    request: IOverlayTranslationRequest,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    const { data } = request.overlay;
    const actions = isJsonValue(data) && isJsonObject(data) ? data[actionsKey] : undefined;
    if (!isJsonArray(actions)) {
      this.refuse(
        request,
        [],
        'it has no `actions` list, so it is not an Overlay 1.0 document',
        collector,
      );
      return [];
    }
    return actions.flatMap((action, index) => {
      const transform = isJsonObject(action)
        ? this.translateAction(action, index, request, collector)
        : this.refuse(
            request,
            [actionsKey, String(index)],
            'the action is not an object',
            collector,
          );
      return transform === null ? [] : [transform];
    });
  }

  /** One action as one transform, or `null` (with the finding raised) when it cannot be one. */
  private translateAction(
    action: IJsonObject,
    index: number,
    request: IOverlayTranslationRequest,
    collector: DiagnosticCollector,
  ): IJsonObject | null {
    const segments = [actionsKey, String(index)];
    const target = action.target;
    if (typeof target !== 'string') {
      return this.refuse(request, segments, 'the action has no string `target`', collector);
    }
    const targetProblem = this.describeTargetProblem(target);
    if (targetProblem !== null) {
      return this.refuse(request, segments, targetProblem, collector);
    }
    const reason = this.buildReason(request.displayPath, index, action.description);
    if (action.remove === true) {
      return { command: removeCommand, reason, args: { target } };
    }
    const update = action.update;
    if (isJsonObject(update)) {
      return { command: mergeCommand, reason, args: { target, value: update } };
    }
    const why =
      update === undefined
        ? 'the action has neither `update` nor `remove: true`'
        : 'its `update` is not an object, and a `merge` transform writes objects only';
    return this.refuse(request, segments, why, collector);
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
    return `its target \`${target}\` uses a selector outside the names, wildcards and indices both JSONPath dialects read alike`;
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

  /** Raises `Import/UntranslatableOverlay` at a node of the overlay, and gives no transform. */
  private refuse(
    request: IOverlayTranslationRequest,
    segments: readonly string[],
    why: string,
    collector: DiagnosticCollector,
  ): null {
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
    return null;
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
