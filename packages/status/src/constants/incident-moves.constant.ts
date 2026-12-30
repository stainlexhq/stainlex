import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IIncidentMove } from '../interfaces/i-incident-move.js';

const { draft, withdrawn, dismissed, investigating, identified, monitoring, resolved } =
  IncidentState;
const { member, token, emergency, monitor } = ChangeActorKind;

/** The public states of an incident that is not over. */
const openStates = [investigating, identified, monitoring];

/** The states of an incident readers can see; a draft, a withdrawn and a dismissed one are never in a public file. */
export const publicIncidentStates: readonly IncidentState[] = [...openStates, resolved];

/** How long after the checks passed a new failure still belongs to the same draft or automatic incident. */
export const comingBackMs = 30 * 60_000;

/**
 * Every move an incident may make (F50, appendix 2 §I). Whatever is not here is refused, and no other place names a move.
 *
 * @remarks
 * `member` is a person on a screen, `token` the API, `emergency` a file written without the admin, and `monitor` what the
 * appendix calls "signal". An update that leaves the state as it is counts as a move from the state to itself.
 */
export const incidentMoves: readonly IIncidentMove[] = [
  { from: [null], to: [draft], makers: [monitor] },
  { from: [null], to: openStates, makers: [member, token, emergency, monitor] },
  // A past incident.
  { from: [null], to: [resolved], makers: [member, token, ChangeActorKind.import] },
  // Another component that fails within ten minutes joins the draft (design part 2 §6.4).
  { from: [draft], to: [draft], makers: [member, token, monitor] },
  { from: [draft], to: publicIncidentStates, makers: [member, token] },
  // One that has only waited for the catch-up, of a component on automatic (design part 2 §6.6).
  { from: [draft], to: [investigating], makers: [monitor], isOnlyWhileAutomatic: true },
  { from: [draft], to: [dismissed], makers: [member, token] },
  // A person who waved a draft away may still change their mind. The monitor may not.
  { from: [dismissed], to: publicIncidentStates, makers: [member, token] },
  { from: [draft], to: [withdrawn], makers: [monitor] },
  { from: [withdrawn], to: [draft], makers: [monitor], withinMs: comingBackMs },
  // Published as a past incident.
  { from: [withdrawn], to: [resolved], makers: [member] },
  { from: openStates, to: openStates, makers: [member, token, emergency] },
  { from: publicIncidentStates, to: [resolved], makers: [member, token, emergency] },
  { from: openStates, to: [resolved], makers: [monitor], isOnlyWhileAutomatic: true },
  { from: [resolved], to: openStates, makers: [member, token] },
  {
    from: [resolved],
    to: openStates,
    makers: [monitor],
    isOnlyWhileAutomatic: true,
    withinMs: comingBackMs,
  },
];
