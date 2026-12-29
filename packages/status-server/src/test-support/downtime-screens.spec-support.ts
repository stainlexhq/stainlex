import { type IDowntime, type IDowntimeOpening, IncidentState } from '@stainlex/status';

import type { IncidentScreens } from './incident-screens.spec-support.js';

/** What stands in the form that adds downtime alone. */
export const newDowntimeMarker = 'data-draft="downtime editor"';

/** What stands in the form that changes downtime alone. */
export const changeMarker = 'name="action" value="change"';

/** When the downtime of the tests is: 10 January 2027, 22:00 to 23:00 in London. */
export const plannedStart = Date.parse('2027-01-10T22:00:00Z');

/** One hour. */
export const hourMs = 3_600_000;

/** @returns the id of a component. */
export async function findComponentId(screens: IncidentScreens, name: string): Promise<string> {
  return (await screens.findPart(name)).slice('part-'.length);
}

/** Fills in the form that adds downtime, with one component by its name, and sends it without a script. */
export async function sendDowntime(
  screens: IncidentScreens,
  values: Readonly<Record<string, string>>,
  componentName = 'Payments API',
): Promise<Response> {
  const html = await screens.open('/downtime/new');
  const part = await findComponentId(screens, componentName);
  return screens.submit(html, newDowntimeMarker, { name: 'Database upgrade', part, ...values });
}

/** Plans downtime without a screen, and gives its address. */
export async function planDowntime(
  screens: IncidentScreens,
  parts: Partial<IDowntimeOpening> = {},
): Promise<string> {
  const { target } = await screens.content.downtimes.open(screens.asMember('owner'), {
    ...{ name: 'Database upgrade', message: 'We are doing planned work.' },
    ...{ scheduledFor: plannedStart, scheduledUntil: plannedStart + hourMs },
    componentIds: [await findComponentId(screens, 'Payments API')],
    ...parts,
  });
  return `/downtime/${target.id}`;
}

/** @returns the downtime at an address; it must be there. */
export async function readDowntimeAt(
  screens: IncidentScreens,
  address: string,
): Promise<IDowntime> {
  const { pathname } = new URL(address, 'https://admin.example.com');
  const downtime = await screens.content.downtimes.read('page', pathname.split('/').at(-1) ?? '');
  if (downtime === null) {
    throw new Error(`there is no ${address}`);
  }
  return downtime;
}

/** @returns how many downtimes of the page are planned or running. */
export async function countPlanned({ content }: IncidentScreens): Promise<number> {
  const states = [IncidentState.scheduled, IncidentState.inProgress];
  return (await content.downtimes.list('page', { states, limit: 99, isLatestFirst: false })).length;
}
