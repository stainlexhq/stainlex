import type { CliStructureArea } from '../enums/cli-structure-area.enum.js';

/** Names on which a pinned CLI and stainlex's differ, and what decided it. */
export interface ICliStructureDifference {
  readonly area: CliStructureArea;
  /** The ruling, decision or evidence row, and what it says. */
  readonly reason: string;
  /** What only the pin has. */
  readonly onlyInPin?: readonly string[];
  /** What only stainlex's CLI has. */
  readonly onlyInStainlex?: readonly string[];
}
