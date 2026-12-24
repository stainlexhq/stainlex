import { ArrayFormat, type IGoTargetModel, type ISdkModel } from '@stainlex/sdk-model';
import { type IUnwritableShape, TargetConfigurationException } from '@stainlex/writer-kit';

import { enableV2ContradictedByCodeStyle } from '../constants/go-surface-options.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import {
  goClientRefusalRows,
  toConfigShape,
} from '../constants/go-client-refusal-rows.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoNamingContext } from '../interfaces/i-go-naming-context.js';
import type { IGoUnwrittenSelection } from '../interfaces/i-go-unwritten-selection.js';

/**
 * Selects the Go surface an SDK is written as, the one rule the writer, the shape finder, the
 * conformance driver and the language profile share (F23, "Two surface generations").
 *
 * @remarks
 * `options.enable_v2: true` selects v2 and everything else, including no option, selects v1: the
 * config reference gives `enable_v2` a default of `false` and says it turns on the V2 generator
 * (config-reference-targets.md, retrieved 2026-11-10), and the observed SDKs agree (hypeman sets it
 * and is v2; knock and OneBusAway set neither and are v1). `options.code_style` has no stated
 * effect (UNCONFIRMED), so it selects nothing; it only conflicts with an `enable_v2` that names the
 * other surface (`Go/ConflictingSurfaceOptions`).
 */
export class SurfaceSelectionService {
  /**
   * Selects the surface.
   *
   * @param goTargetModel - the Go target, or `null` when `targets.go` is absent.
   * @returns v2 when `enable_v2` is `true`, otherwise v1.
   * @throws TargetConfigurationException (`Go/ConflictingSurfaceOptions`) when `code_style` and
   *   `enable_v2` name different surfaces.
   */
  selectSurface(goTargetModel: IGoTargetModel | null): GoSurface {
    const enableV2 = goTargetModel?.enableV2;
    const codeStyle = goTargetModel?.codeStyle;
    const contradictedEnableV2 =
      codeStyle === undefined || codeStyle === null
        ? undefined
        : enableV2ContradictedByCodeStyle.get(codeStyle);
    if (contradictedEnableV2 !== undefined && enableV2 === contradictedEnableV2) {
      throw new TargetConfigurationException(
        goTarget,
        'Go/ConflictingSurfaceOptions',
        'targets.go.options.code_style',
        `targets.go.options.code_style ('${codeStyle}') and targets.go.options.enable_v2 (${String(enableV2)}) name different Go surfaces. Remove one of them, or make them agree.`,
      );
    }
    return enableV2 === true ? GoSurface.v2 : GoSurface.v1;
  }

  /**
   * Resolves what every name of the SDK is written with.
   *
   * @param model - the SDK model.
   * @returns the model's casing and the selected surface.
   * @throws TargetConfigurationException (`Go/ConflictingSurfaceOptions`) as `selectSurface` does.
   */
  resolveNamingContext(model: ISdkModel): IGoNamingContext {
    return { casing: model.casing, surface: this.selectSurface(model.goTarget) };
  }

  /**
   * Lists what the surface options ask for that the writer does not write yet, so core reports each
   * as `Unsupported/NotYetWritten` and does not build the target (P1), and the `indices` query array
   * format on v2: H's v2 `apiquery` panics when it builds that format's encoder
   * (H:internal/apiquery/encoder.go:305-306@8dd4897; `runtime/v2/internal/apiquery/encoder.go`
   * keeps the panic), so no SDK that could reach it is written. Moved here from
   * `GoUnwritableShapeFinder` in task 1312.
   *
   * @param model - the SDK model: its Go target, absent or not, and its query settings.
   * @param surface - the surface the model selects.
   * @returns a shape for each of: a string `enable_v2` (the reference's prose mentions
   *   `migration`, its type says boolean: UNCONFIRMED) and `code_style: v2_migration`, which names
   *   no surface, then the `indices` format on v2. Both surfaces are written (v1 since task 455), so
   *   neither is refused as a whole.
   */
  listUnwrittenSurfaceShapes(model: ISdkModel, surface: GoSurface): IUnwritableShape[] {
    const { goTarget: goTargetModel } = model;
    const unwritten: IGoUnwrittenSelection[] = [];
    if (typeof goTargetModel?.enableV2 === 'string') {
      unwritten.push({
        description: `enable_v2 as the string '${goTargetModel.enableV2}'`,
        option: 'enable_v2',
      });
    }
    if (goTargetModel?.codeStyle === 'v2_migration') {
      unwritten.push({ description: 'code_style v2_migration', option: 'code_style' });
    }
    const isIndicesOnV2 =
      surface === GoSurface.v2 && model.querySettings.arrayFormat === ArrayFormat.indices;
    return [
      ...unwritten.map(({ description, option }) =>
        toConfigShape(
          goClientRefusalRows.surfaceSelection,
          `targets.go.options.${option}`,
          description,
        ),
      ),
      ...(isIndicesOnV2
        ? [toConfigShape(goClientRefusalRows.indicesArrayFormat, 'query_settings.array_format')]
        : []),
    ];
  }
}
