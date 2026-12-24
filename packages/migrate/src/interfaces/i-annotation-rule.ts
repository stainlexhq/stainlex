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
   * The `stainlex.yml` key paths the rule may write, dot-separated from the document root, such as
   * `client_settings.opts` or `resources.$resource.methods.$method_name`.
   *
   * @remarks
   * Declared up front so the annotation engine can check every rule against the documented keys
   * when it is built, before any spec is read, and refuse a rule that would invent a key. A segment
   * that starts with `$` is a slot the spec fills (`$resource`, `$method_name`, `$method`); every
   * other segment must be a documented key. A fragment the rule returns must fall under one of
   * these paths.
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
