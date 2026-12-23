import type { ModelWireUse } from '@stainlex/sdk-model';

/**
 * The surface-positions sidecar a writer writes beside its output (`.stainlex/surface-positions.json`,
 * F41, design 3 §10.2): each recorded surface path's side of the wire.
 */
export type ISurfacePositionsFile = Readonly<Record<string, ModelWireUse>>;
