import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IComponentSignal } from '../interfaces/i-component-signal.js';
import type { IFailingComponent } from '../interfaces/i-failing-component.js';
import type { INoticeComponent } from '../interfaces/i-notice-component.js';

/**
 * Says which components of an incident do not work, with the checks that say so (F50, design part 2 §6.5).
 *
 * @param claimed - what the incident says of its components.
 * @param components - the page's components, by id.
 * @param signals - what the checks say this minute.
 * @param startedAt - when the incident began, for a component whose checks do not say it.
 * @returns the components that fail.
 */
export function describeFailing(
  claimed: readonly IClaimedStatus[],
  components: ReadonlyMap<string, INoticeComponent>,
  signals: readonly IComponentSignal[],
  startedAt: number,
): IFailingComponent[] {
  return claimed
    .filter(({ status }) => status !== ComponentStatus.operational)
    .map(({ id }) => {
      const signal = signals.find(({ componentId }) => componentId === id);
      const checks = signal?.verdicts.filter(
        ({ isKnown, isFailingNow, isConfirmed }) => isKnown && (isFailingNow || isConfirmed),
      );
      return {
        name: components.get(id)?.name ?? '',
        checkNames: checks?.map(({ checkName }) => checkName) ?? [],
        failingSince: signal?.failingSince ?? startedAt,
      };
    });
}
