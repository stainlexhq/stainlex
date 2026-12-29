/** A component that fails, and the checks that say so, for the team alone (F50, design part 2 §6.5). */
export interface IFailingComponent {
  /** The component's name. */
  name: string;
  /** The checks that fail; none when the monitor says nothing just now. */
  checkNames: readonly string[];
  /** The first failure, in milliseconds since 1970. */
  failingSince: number;
}
