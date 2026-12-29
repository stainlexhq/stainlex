import { ComponentStatus } from '../enums/component-status.enum.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';

/**
 * Leaves out the components a team shows only while they do not work (F50, SP-15).
 *
 * @param components - the model's components.
 * @returns those a reader sees now, which are also those the headline counts.
 */
export function listVisibleComponents(components: readonly ISiteComponent[]): ISiteComponent[] {
  return components.filter(
    ({ isShownOnlyWhenDegraded, shownStatus }) =>
      !isShownOnlyWhenDegraded || shownStatus !== ComponentStatus.operational,
  );
}
