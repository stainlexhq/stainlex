/** The columns of a group that an import fills (F50, appendix §A, table `componentGroup`). */
export interface IGroupImportRow {
  id: string;
  name: string;
  description: string | null;
  position: number;
  createdAt: number;
  updatedAt: number;
}

/** The columns of a component that an import fills (table `component`), in the database's own values. */
export interface IComponentImportRow extends IGroupImportRow {
  groupId: string | null;
  startDate: string | null;
  ownStatus: string;
  isUptimeShown: number;
  isShownOnlyWhenDegraded: number;
}
