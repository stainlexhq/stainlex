import type { IComponentGroupFields } from './i-component-group-fields.js';

/**
 * A group of components, one level deep (F50, appendix §A, table `componentGroup`).
 *
 * @remarks
 * It may be empty. Which components it has is said by their `groupId`.
 */
export interface IComponentGroup extends Omit<IComponentGroupFields, 'componentIds'> {
  /** Its id: 12 characters, or up to 40 when it was imported. */
  id: string;
  /** Its place among the groups and the components without one. */
  position: number;
  /** When it was made, in milliseconds since 1970. */
  createdAt: number;
  /** When its texts or its components were last set on it. */
  updatedAt: number;
}
