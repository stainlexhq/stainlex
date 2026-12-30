import type { IAdminAsset } from './i-admin-asset.js';

/** A stylesheet that a listener serves from memory, with the typefaces it names. */
export interface IStyleAssets {
  /** The stylesheet. */
  style: IAdminAsset;
  /** The typefaces. */
  fonts: readonly IAdminAsset[];
}
