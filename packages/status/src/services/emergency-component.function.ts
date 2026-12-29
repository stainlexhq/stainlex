import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import { readFileTime } from './emergency-fields.function.js';
import {
  findWorstStatus,
  type IComponentClaims,
  type IHandStatus,
  rebuildSpans,
} from './emergency-spans.function.js';

/** What the events of a page claimed for its components before the files, and what they claim with them. */
export interface IPageClaims {
  before: readonly IComponentClaim[];
  after: readonly IComponentClaim[];
}

/** What the files say of components themselves. */
interface IHandChange extends IHandStatus {
  file: EmergencyFile;
}

/**
 * Finds the files that name a component the page does not have.
 *
 * @param files - the files.
 * @param componentIds - the ids of the components on the page.
 * @returns why each of them does not fit, by its id.
 */
export function refuseUnknownComponents(
  files: readonly EmergencyFile[],
  componentIds: ReadonlySet<string>,
): Map<string, TargetMissingException> {
  const refused = files.filter(
    ({ action, fields }) =>
      action === EmergencyAction.setComponent &&
      'componentId' in fields &&
      !componentIds.has(fields.componentId),
  );
  return new Map(
    refused.map(({ id }) => [id, new TargetMissingException(ChangeTargetKind.component)]),
  );
}

/**
 * Works out what a component shows once files are applied (F50, design part 1 §4.3 and §5.4): the worst of its own status and
 * what open events claim.
 *
 * @remarks
 * Of several files that set its status the last one counts, whichever of them reached the page first.
 *
 * @param component - the component as the page has it.
 * @param files - every file, in the order in which they count.
 * @param heldIds - the ids of those the page holds already.
 * @param claims - what the events of the page claim.
 * @returns the component; the same one when nothing about it changes. Its uptime is still to be worked out.
 */
export function applyToComponent(
  component: ISiteComponent,
  files: readonly EmergencyFile[],
  heldIds: ReadonlySet<string>,
  claims: IPageClaims,
): ISiteComponent {
  const handChanges = listHandChanges(files, component.id);
  const newChanges = handChanges.filter(({ file }) => !heldIds.has(file.id));
  const [claimedBefore, claimedAfter] = [claims.before, claims.after].map((all) =>
    selectClaims(all, component.id),
  );
  const isClaimedAsBefore = JSON.stringify(claimedBefore) === JSON.stringify(claimedAfter);
  if (newChanges.length === 0 && isClaimedAsBefore) return component;

  const byHandBefore = describeHandBefore(component, handChanges, heldIds);
  const byHand = [...byHandBefore.slice(0, 1), ...handChanges];
  const last = handChanges.at(-1);
  const isSetAnew = last !== undefined && newChanges.includes(last);
  const ownStatus = isSetAnew ? last.status : component.ownStatus;
  const changes = {
    before: { events: claimedBefore ?? [], byHand: byHandBefore },
    after: { events: claimedAfter ?? [], byHand },
  };
  return {
    ...component,
    ownStatus,
    updatedAtMs: Math.max(component.updatedAtMs, ...newChanges.map(({ sinceMs }) => sinceMs)),
    shownStatus: resolveShownStatus(ownStatus, changes.after),
    uptime:
      component.uptime === null
        ? null
        : {
            ...component.uptime,
            spans: rebuildSpans({ spans: component.uptime.spans, ...changes }),
          },
  };
}

/** @returns the worst of a component's own status and the claims that have not ended. */
function resolveShownStatus(
  ownStatus: ComponentStatus,
  { events }: IComponentClaims,
): ComponentStatus {
  const open = events.filter(({ endedAt }) => endedAt === null).map(({ status }) => status);
  return findWorstStatus([ownStatus, ...open]) ?? ownStatus;
}

/** @returns the files that set the status of one component, in their order. */
function listHandChanges(files: readonly EmergencyFile[], componentId: string): IHandChange[] {
  return files.flatMap((file) => {
    if (file.action !== EmergencyAction.setComponent) return [];
    if (file.fields.componentId !== componentId) return [];
    return [{ file, sinceMs: readFileTime(file), status: file.fields.status }];
  });
}

/**
 * Tells what was set by hand before the new files, as far as anybody can know: the page tells the present status only, and
 * not since when.
 *
 * @returns the statuses. The first one stands for the time before the first file.
 */
function describeHandBefore(
  { ownStatus }: ISiteComponent,
  handChanges: readonly IHandChange[],
  heldIds: ReadonlySet<string>,
): IHandStatus[] {
  const held = handChanges.filter(({ file }) => heldIds.has(file.id));
  // Somebody has changed it in the admin since: then the files tell nothing about now.
  const isLastWord = held.at(-1)?.status === ownStatus;
  return isLastWord
    ? [{ sinceMs: -Infinity, status: ComponentStatus.operational }, ...held]
    : [{ sinceMs: -Infinity, status: ownStatus }];
}

/** @returns what is claimed for one component. */
function selectClaims(
  claims: readonly IComponentClaim[],
  componentId: string,
): IComponentClaims['events'] {
  return claims
    .filter((claim) => claim.componentId === componentId)
    .map(({ endedAt, startedAt, status }) => ({ status, startedAt, endedAt }));
}
