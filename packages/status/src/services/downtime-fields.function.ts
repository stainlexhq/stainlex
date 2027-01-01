import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeFields } from '../interfaces/i-downtime-fields.js';
import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import type { IDowntimeSteps } from '../interfaces/i-downtime-steps.js';
import { toChangeTexts } from './change-texts.function.js';
import { assertIncidentName } from './incident-check.function.js';
import { toTimeText } from './incident-texts.function.js';

/** @returns what a person can no longer change once the downtime has begun: its record would no longer be true. */
function describeSettled({
  scheduledFor,
  componentIds,
  isStartAutomatic,
  isClaimingComponents,
}: IDowntimeFields): string {
  // The same components in another order are the same.
  const ids = [...new Set(componentIds)].toSorted();
  return [scheduledFor, isStartAutomatic, isClaimingComponents, ...ids].join(' ');
}

/** @returns the fields a maker sets, as a downtime has them (F50, SP-52). */
export function toDowntimeFields({
  name,
  scheduledFor,
  scheduledUntil,
  components,
  steps,
}: IDowntime): IDowntimeFields {
  return {
    ...{ name, scheduledFor, scheduledUntil, componentIds: components.map(({ id }) => id) },
    isStartAutomatic: steps.start.isOn,
    isClaimingComponents: steps.claim.isOn,
    isEndAutomatic: steps.end.isOn,
    isReleasingComponents: steps.release.isOn,
    ...steps.telling,
  };
}

/**
 * Turns the fields a maker sets into the parts of a downtime that follow from them (F50, SP-52, SP-59).
 *
 * @param fields - all the fields.
 * @returns the parts. Each step is due at its end of the window, and which are done is still to be worked out.
 */
export function describeDowntimeParts({
  name,
  scheduledFor,
  scheduledUntil,
  componentIds,
  ...switches
}: IDowntimeFields): Pick<
  IDowntime,
  'name' | 'scheduledFor' | 'scheduledUntil' | 'components' | 'steps'
> {
  const { isStartAutomatic, isClaimingComponents, isEndAutomatic, isReleasingComponents } =
    switches;
  const { isReminding, isTellingStart, isTellingEnd } = switches;
  const status = isClaimingComponents
    ? ComponentStatus.underMaintenance
    : ComponentStatus.operational;
  const steps: IDowntimeSteps = {
    start: { dueAt: scheduledFor, isOn: isStartAutomatic, doneAt: null },
    claim: { dueAt: scheduledFor, isOn: isClaimingComponents, doneAt: null },
    end: { dueAt: scheduledUntil, isOn: isEndAutomatic, doneAt: null },
    release: { dueAt: scheduledUntil, isOn: isReleasingComponents, doneAt: null },
    telling: { isReminding, isTellingStart, isTellingEnd },
  };
  const components = [...new Set(componentIds)].map((id) => ({ id, status }));
  return { name, scheduledFor, scheduledUntil, components, steps };
}

/** Refuses a title that does not fit, and a window that does not end after it starts (F50, SP-52). */
export function assertDowntimeFields({
  name,
  scheduledFor,
  scheduledUntil,
}: IDowntimeFields): void {
  assertIncidentName(name);
  if (scheduledUntil <= scheduledFor) {
    throw new ChangeRefusedException(ChangeRefusal.windowBackwards);
  }
}

/** Refuses to speak of a component that the downtime is not about (F50, SP-53). */
export function assertComponentsPlanned(
  { componentIds }: IDowntimeFields,
  spokenOfIds: readonly string[],
): void {
  if (spokenOfIds.some((id) => !componentIds.includes(id))) {
    throw new ChangeRefusedException(ChangeRefusal.componentNotInDowntime);
  }
}

/** Refuses to change, once a downtime has begun, what was settled then (F50, SP-53). */
export function assertSettledFieldsKept(
  { state }: IDowntime,
  present: IDowntimeFields,
  changed: IDowntimeFields,
): void {
  const isChanged = describeSettled(present) !== describeSettled(changed);
  if (state !== IncidentState.scheduled && isChanged) {
    throw new ChangeRefusedException(ChangeRefusal.downtimeBegun);
  }
}

/**
 * Turns what a maker says of a downtime into the texts the change log keeps (F50, design part 1 §4.2).
 *
 * @param fields - what was said.
 * @returns a text for each field that was set, a time as in `2026-12-29T00:00:00.000Z`.
 */
export function toDowntimeTexts({
  scheduledFor,
  scheduledUntil,
  displayAt,
  ...others
}: Partial<IDowntimeOpening>): IChangeText[] {
  return toChangeTexts({
    ...others,
    scheduledFor: toTimeText(scheduledFor),
    scheduledUntil: toTimeText(scheduledUntil),
    displayAt: toTimeText(displayAt),
  });
}
