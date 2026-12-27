import type { ISdkModel } from '@stainlex/sdk-model';
import type { ITargetInspection, IUnwritableShape } from '@stainlex/writer-kit';

import type { IReadmeExampleFallback } from './i-readme-example-fallback.js';
import type { ISkippedMember } from './i-skipped-member.js';

/**
 * How `--skip-unsupported` ended for one target (`UnsupportedSkipService`, task 1313).
 */
export interface ITargetSkipOutcome {
  /** The SDK model the target's writer writes: the skips written in, or the model itself. */
  writtenModel: ISdkModel;
  /**
   * The writer's last inspection, of the written model, with no shape, when every shape was
   * skipped; else, for a blocked target, its first inspection with every shape any pass met.
   */
  inspection: ITargetInspection;
  /** The methods and models left out, in the order they were found; none for a blocked target. */
  skippedMembers: readonly ISkippedMember[];
  /**
   * The methods left out of the generated MCP server that the SDK keeps (F31, M9 task 760), in the order they were
   * found, with or without the flag (R93); none for a blocked target.
   */
  mcpHiddenMembers: readonly ISkippedMember[];
  /** The refusals that left out the MCP server, or its Docker image, with or without the flag (R93). */
  mcpOmissions: readonly IUnwritableShape[];
  /** The README examples moved off a skipped method, one per skipped method; none for a blocked target. */
  readmeFallbacks: readonly IReadmeExampleFallback[];
}
