import type { IUnwritableShapeRow } from '@stainlex/writer-kit';

/**
 * One thing the Python writer refuses about a subject of the SDK model: an option, a resource, a
 * method or a model. Unconfirmed name.
 */
export interface IScopeRule<TSubject> {
  /** The refusal registry row it refuses through (task 1312), whose reason completes "… : <reason>". */
  row: IUnwritableShapeRow;
  /**
   * @param subject - the subject.
   * @returns `true` when the writer cannot write the subject because of this.
   */
  isRefused(subject: TSubject): boolean;
}
