/** A component or a group, as far as it takes to name it. */
export interface INamedRow {
  id: string;
  name: string;
}

/** A component with its group, by which it is told from another one of its name. */
export interface IComponentNameRow extends INamedRow {
  groupId: string | null;
}
