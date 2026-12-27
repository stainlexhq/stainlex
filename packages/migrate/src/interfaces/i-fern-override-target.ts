import type { IJsonObject } from '@stainlex/config';

/**
 * What a Fern spec's override files apply to (from-fern §3).
 */
export interface IFernOverrideTarget {
  /** The project root, which the transforms' reasons name the files from. */
  rootDirectory: string;
  /** The spec as loaded, which says which root keys exist. */
  document: IJsonObject;
}
