import type { IJsonObject } from '@stainlex/config';

import type { ISpeakeasyWorkflowOverlay } from './i-speakeasy-workflow-overlay.js';

/**
 * One `sources.<name>` entry of `workflow.yaml` (reference: https://www.speakeasy.com/docs/speakeasy-reference/workflow-file,
 * retrieved 2026-12-24; fields checked against the pinned mistral `workflow.yaml`).
 */
export interface ISpeakeasyWorkflowSource {
  /** The source's key. */
  name: string;
  /** The `location` of each entry of `inputs`, in order; several mean the inputs are merged. */
  inputLocations: readonly string[];
  /** The `overlays` entries, in order. */
  overlays: readonly ISpeakeasyWorkflowOverlay[];
  /** The `transformations` entries, in order, each one a one-key mapping such as `{ cleanup: true }`. */
  transformations: readonly IJsonObject[];
  /** Whether the source has a `registry` block, which publishes the spec to Speakeasy's registry. */
  hasRegistry: boolean;
}
