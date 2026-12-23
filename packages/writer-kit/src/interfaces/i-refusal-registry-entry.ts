import type { IUnwritableShapeRow } from './i-unwritable-shape-row.js';

/**
 * One row of a target's refusal registry with its stable id, which the support matrix renders rows
 * by (task 1370): `<table>.<key>`, for example `method.positionalParameter`.
 */
export interface IRefusalRegistryEntry {
  /** The row's stable id: its table and its key in that table. */
  id: string;
  /** The row. */
  row: IUnwritableShapeRow;
}
