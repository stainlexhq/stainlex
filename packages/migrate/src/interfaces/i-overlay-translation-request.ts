import type { IJsonObject } from '@stainlex/config';
import type { IParsedYaml } from '@stainlex/source-positions';

/**
 * One OpenAPI Overlay 1.0 file for `OverlayTransformService` to translate (M19 design §4.2).
 */
export interface IOverlayTranslationRequest {
  /** The overlay, parsed with its positions, so a finding points at the action's line. */
  overlay: IParsedYaml;
  /**
   * The overlay's path as the user knows it, relative to the project and POSIX, such as
   * `.speakeasy/python-overlay.yaml`; every transform's `reason` names it.
   */
  displayPath: string;
  /**
   * The spec's data, as loaded, before any transform. An `update` target is evaluated against it to
   * tell an array (Overlay appends) from an object (Overlay merges).
   */
  spec: IJsonObject;
}
