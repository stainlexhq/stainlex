import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { ICheckVerdict } from './i-check-verdict.js';
import type { ISignal } from './i-signal.js';

/** What the checks say about one component this minute (F50, design part 2 §6.4). */
export interface IComponentSignal extends ISignal {
  /** The component. */
  componentId: string;
  /** How bad it is; `null` while no check fails. */
  status: ComponentStatus | null;
  /** What each of its checks says. */
  verdicts: readonly ICheckVerdict[];
}
