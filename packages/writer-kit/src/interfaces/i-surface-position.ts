import type { ModelWireUse } from '@stainlex/sdk-model';

/**
 * Where one public data declaration of a written SDK sits on the wire, as its writer records it in
 * the surface-positions sidecar (F41, design 3 §10.2): what a caller sends, what the API returns, or
 * both.
 */
export interface ISurfacePosition {
  /**
   * The declaration's path as the target's surface reader writes it (`Acme.Pet`, `types.Pet`,
   * `PetStatusAvailable`), so the reader finds it without knowing the writer.
   */
  path: string;
  /** The side of the wire it is used on. */
  position: ModelWireUse;
}
