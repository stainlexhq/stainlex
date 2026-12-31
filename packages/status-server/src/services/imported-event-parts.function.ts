import {
  ComponentStatus,
  type IImportedIncident,
  IncidentImpact,
  IncidentState,
  type ImportedUpdate,
} from '@stainlex/status';

import type {
  IStatuspageIncident,
  IStatuspageIncidentUpdate,
} from '../interfaces/i-statuspage-incident.js';
import type { HtmlToMarkdownService } from './html-to-markdown.service.js';

/** The states by Statuspage's names, which are ours too. */
const states: ReadonlyMap<string, IncidentState> = new Map([
  ...Object.values(IncidentState).map((state) => [String(state), state] as const),
  // An incident with a published postmortem is a resolved one.
  ['postmortem', IncidentState.resolved],
]);

/** The impacts by Statuspage's names, which are ours too. */
const impacts: ReadonlyMap<string, IncidentImpact> = new Map(
  Object.values(IncidentImpact).map((impact) => [impact, impact]),
);

/** The statuses of components by Statuspage's names, which are ours too. */
const statuses: ReadonlyMap<string, ComponentStatus> = new Map(
  Object.values(ComponentStatus).map((status) => [status, status]),
);

/** @returns whether a row of Statuspage's incidents is a planned maintenance, as the preview counts them. */
export function isMaintenance({ scheduled_for }: IStatuspageIncident): boolean {
  return scheduled_for !== null;
}

/** @returns whether anything was ever said about an incident, besides a postmortem. Here its state follows from that. */
export function hasUpdates({ incident_updates }: IStatuspageIncident): boolean {
  return incident_updates.some(({ status }) => status !== 'postmortem');
}

/** @returns a state by its name at Statuspage; another one when nobody here knows the name. */
export function toImportedState(name: string, otherwise: IncidentState): IncidentState {
  return states.get(name) ?? otherwise;
}

/** @returns the status of a component by its name at Statuspage. */
export function toImportedStatus(name: string): ComponentStatus {
  return statuses.get(name) ?? ComponentStatus.operational;
}

/** @returns what an incident and a maintenance both have, but for the updates. */
export function toImportedParts({
  created_at,
  id,
  impact,
  impact_override,
  metadata,
  name,
  updated_at,
}: IStatuspageIncident): Omit<IImportedIncident, 'updates' | 'startedAt' | 'postmortem'> {
  const metadataJson = JSON.stringify(metadata ?? {});
  return {
    ...{ id, name, createdAt: Date.parse(created_at), updatedAt: Date.parse(updated_at) },
    impact: impacts.get(impact) ?? IncidentImpact.none,
    impactOverride: impacts.get(impact_override ?? '') ?? null,
    metadataJson: metadataJson === '{}' ? null : metadataJson,
  };
}

/**
 * Turns the updates of an incident or a maintenance into ours, in the order of their times (F50, design part 3 §13).
 *
 * @remarks
 * **Here the last update says what state an incident is in; at Statuspage the incident does.** The two agree but when somebody has
 * given an earlier update a later time, as the example of every new page has. Such an update gets the time of the one that decides,
 * so that what is closed stays closed. All other times stay as they are.
 *
 * @param incident - the incident or the maintenance.
 * @param state - the state it is in.
 * @param texts - turns the texts into Markdown.
 * @returns the updates, without what they say of components.
 */
export function toImportedUpdates(
  { incident_updates }: IStatuspageIncident,
  state: IncidentState,
  texts: HtmlToMarkdownService,
): ImportedUpdate[] {
  const written = incident_updates
    // The text of a postmortem is among them too, and comes over as the postmortem.
    .filter(({ status }) => status !== 'postmortem')
    .toReversed()
    .toSorted((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .map((update) => toUpdate(update, state, texts));
  const decisive = written.findLast((update) => update.state === state) ?? written.at(-1);
  if (decisive === undefined) return [];
  return [
    ...written
      .filter((update) => update !== decisive)
      .map((update) => ({
        ...update,
        displayAt: Math.min(update.displayAt, decisive.displayAt),
      })),
    // Of several with one time the last one counts.
    { ...decisive, state },
  ].toSorted((a, b) => a.displayAt - b.displayAt);
}

function toUpdate(
  { body, created_at, display_at, id, status }: IStatuspageIncidentUpdate,
  state: IncidentState,
  texts: HtmlToMarkdownService,
): ImportedUpdate {
  return {
    ...{ id, state: toImportedState(status, state), body: texts.convert(body) },
    ...{ displayAt: Date.parse(display_at), createdAt: Date.parse(created_at), components: [] },
  };
}
