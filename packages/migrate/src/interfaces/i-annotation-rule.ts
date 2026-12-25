import type { JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import type { IConfigFragment } from './i-config-fragment.js';

/**
 * One row of a source's annotation table: how one vendor spec extension (`x-fern-*`,
 * `x-speakeasy-*`, `x-readme`) becomes config (M19 design §4.2, task 1514).
 *
 * @remarks
 * The Fern and Speakeasy adapters supply their rows; the `x-readme` rows run on every spec
 * bootstrap. The spec is never edited: a rule only returns config fragments, which the engine merges
 * in the shared field order. A rule may write only a documented config key, so no rule invents one.
 */
export interface IAnnotationRule {
  /** The extension the rule reads, such as `x-fern-sdk-group-name`. */
  extensionName: string;
  /** The kind of object the extension sits on. */
  placement: AnnotationPlacement;
  /**
   * The stainlex.yml key paths the rule may write, dotted, `*` standing for one map name. The
   * engine's slot segments (`$resource`, `$method_name`, `$method.<setting>`) are allowed; empty for
   * a rule that only reports.
   */
  readonly configKeys: readonly string[];
  /**
   * Turns one occurrence of the extension into config.
   *
   * @param value - the extension's value, as parsed.
   * @param pointer - the JSON pointer of the object that carries the extension, such as
   *   `/paths/~1pets/get`.
   * @param collector - where a value that cannot map is reported, as an `Import/*` finding.
   * @returns the fragments the value sets, in a stable order; empty when it maps to nothing.
   */
  convert(
    value: JsonValue,
    pointer: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[];
}
