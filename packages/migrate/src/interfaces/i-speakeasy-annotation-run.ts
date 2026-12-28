import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IConfigFragment } from './i-config-fragment.js';

/**
 * What the Speakeasy annotation rules make of one annotated spec: the config they set and what they
 * reported.
 */
export interface ISpeakeasyAnnotationRun {
  /** The fragments to lay over the bootstrap guess. */
  fragments: readonly IConfigFragment[];
  /** Every finding raised while converting. */
  findings: readonly IDiagnostic[];
}
