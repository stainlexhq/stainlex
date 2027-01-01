/** The imported days of one component as the public model's query gives them (F50, appendix §A, table `componentDay`). */
export interface IImportedDaysRow {
  /** The component. */
  componentId: string;
  /** Each day with its seconds of major and of partial outage, such as `2026-12-30 273 0`, with a comma between two. */
  daysText: string;
}
