import type { IComponent, IComponentGroup } from '@stainlex/status';

/** What the incidents of one answer are mapped with. */
export interface IApiEventContext {
  /** The page. */
  pageId: string;
  /** Every component the page ever had, by id: an old update may name one that has left it. */
  componentsById: ReadonlyMap<string, IComponent>;
  /** The groups, by id. */
  groupsById: ReadonlyMap<string, IComponentGroup>;
}
