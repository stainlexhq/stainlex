import type { ComponentStatus } from '../enums/component-status.enum.js';

/** What an imported group and an imported component both have (F50, design part 3 §13): the ids and times of the old page. */
interface IImportedPart {
  id: string;
  name: string;
  description: string | null;
  /** Its place on the page, or within its group. */
  position: number;
  /** In milliseconds since 1970. */
  createdAtMs: number;
  /** As `createdAtMs`. */
  updatedAtMs: number;
}

/** A group of components as an import brings it. */
export type ImportedGroup = IImportedPart;

/** A component as an import brings it. */
export interface IImportedComponent extends IImportedPart {
  /** Its group. When there is no such group, the component stands by itself. */
  groupId: string | null;
  /** The status it has by itself, without what open incidents say about it. */
  ownStatus: ComponentStatus;
  /** Since when it has had that status at the least, in milliseconds since 1970. */
  ownStatusSinceMs: number;
  /** The first day that counts, `YYYY-MM-DD` in the page's zone. */
  startDate: string | null;
  isUptimeShown: boolean;
  isShownOnlyWhenDegraded: boolean;
}

/** The downtime of one component on one day, as the old page counted it. */
export interface IImportedComponentDay {
  componentId: string;
  /** `YYYY-MM-DD` in the page's zone. */
  day: string;
  majorSeconds: number;
  partialSeconds: number;
}
