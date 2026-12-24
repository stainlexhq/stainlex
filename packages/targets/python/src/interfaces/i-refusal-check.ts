import type { IShapeRefusal } from '@stainlex/writer-kit';

/**
 * One check of a refusal table: a refusal registry row (task 1312) and whether it holds. The first
 * refused check names the refusal.
 */
export interface IRefusalCheck extends IShapeRefusal {
  /** Whether the shape is refused. */
  isRefused: boolean;
}
