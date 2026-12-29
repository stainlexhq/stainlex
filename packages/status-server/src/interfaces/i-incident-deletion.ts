/** The question before an incident is deleted, after an answer that did not do (F50, look guide §8.3). */
export interface IIncidentDeletion {
  /** The name the person typed. */
  typedName: string;
  /** What is wrong with it. */
  error?: string;
}
