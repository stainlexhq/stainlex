import type { IJsonObject } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { IPointerPositionIndex } from '@stainlex/openapi';

/**
 * The state `AnnotationFragmentMergeService` deduplicates pagination schemes in, during one merge.
 */
export interface IPaginationSchemeDedupContext {
  /** The schemes kept so far, in the order first proposed. */
  schemes: IJsonObject[];
  /** A dropped duplicate's name, to the kept scheme's name a method's `paginated` is pointed at. */
  schemeRenames: Map<string, string>;
  /** Where each spec node sits. */
  positions: IPointerPositionIndex;
  /** Receives a finding for a name proposed twice with different shapes. */
  collector: DiagnosticCollector;
}
