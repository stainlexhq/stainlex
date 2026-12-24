import type { IJsonObject } from '@stainlex/config';
import type { IPointerPositionIndex } from '@stainlex/openapi';

import type { IAnnotationRule } from './i-annotation-rule.js';

/**
 * One spec for `SpecAnnotationConversionService` to read vendor annotations from (M19 design §4.2).
 */
export interface IAnnotationConversionRequest {
  /** The spec's data, as loaded; it is read, never edited. */
  document: IJsonObject;
  /** Where each node of the spec sits, so a finding points at the annotated node. */
  positions: IPointerPositionIndex;
  /** The source's rule table, in its order: the Fern, Speakeasy or `x-readme` rows. */
  rules: readonly IAnnotationRule[];
}
