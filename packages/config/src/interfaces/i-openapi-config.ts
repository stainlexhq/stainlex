import type { ITransformConfig } from './i-transform-config.js';

/**
 * The `openapi` section of `stainless.yml`, as far as the transform stage reads it (F5).
 *
 * @remarks
 * The schema types the code-sample keys too; this interface lists only what stainlex reads. The
 * deprecated `transformations` spelling is not listed: validation copies it under `transforms`
 * when `transforms` is unset, so a reader sees one list whichever spelling the file used.
 */
export interface IOpenApiConfig {
  /** The transforms, run in declared order before the spec is validated. */
  readonly transforms?: readonly ITransformConfig[];
  /**
   * The docs tools that code samples are written for: one provider's name, or each provider with
   * whether it is on (F36).
   */
  readonly code_samples?: string | Readonly<Record<string, boolean>>;
  /** Whether each language's samples are written, by language; an absent one keeps its default (F36). */
  readonly code_sample_languages?: Readonly<Record<string, boolean>>;
}
