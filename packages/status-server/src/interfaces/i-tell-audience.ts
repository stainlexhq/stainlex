/** People who chose the same components. */
export interface IAudienceGroup {
  /** The ids of the components they follow. */
  readonly componentIds: readonly string[];
  /** How many they are. */
  readonly count: number;
}

/**
 * Who can be told, for the script to count them while somebody ticks components. It has counts and nobody's address.
 */
export interface ITellAudience {
  /** How many follow the whole page. */
  readonly wholePageCount: number;
  /** Everybody else; `null` when they have chosen in more ways than a screen should carry. */
  readonly groups: readonly IAudienceGroup[] | null;
}
