import type { IComponent, IComponentGroup } from '@stainlex/status';

/** A group with its components, or components next to each other that are in none, in the page's order. */
export interface IComponentSection {
  /** The group; `null` for components without one. */
  group: IComponentGroup | null;
  /** The components. */
  components: IComponent[];
}
