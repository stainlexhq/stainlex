import { zoneCookieName } from '../browser/zone-cookie.js';
import { currentZoneNames, personZoneWords } from '../constants/person-zone.constant.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IPersonZone } from '../interfaces/i-person-zone.js';
import { toCookiePattern } from './cookie-pattern.function.js';
import { formatPlace } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';

const cookiePattern = toCookiePattern(zoneCookieName, String.raw`[\w+/-]{1,64}`);

/** @returns whether the runtime knows a zone. */
function isKnownZone(zoneId: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zoneId });
    return zoneId !== '';
  } catch {
    return false;
  }
}

/** @returns a zone of the person's own by its present name. */
function toOwnZone(zoneId: string): IPersonZone {
  const currentName = currentZoneNames.get(zoneId) ?? zoneId;
  return { zoneId: currentName, place: formatPlace(currentName), isOwn: true };
}

/**
 * Finds the zone in which a person reads and types times (F50, design part 2 §8.1). Every screen of the admin that shows a
 * person's own time asks here.
 *
 * @param request - the request. The admin's script leaves the browser's zone in a cookie.
 * @param pageZoneId - the zone of the page, which counts while the person's is not known, such as without a script.
 * @returns the zone.
 */
export function resolvePersonZone(request: Request, pageZoneId: string): IPersonZone {
  const zoneId = cookiePattern.exec(request.headers.get('Cookie') ?? '')?.[1] ?? '';
  return isKnownZone(zoneId)
    ? toOwnZone(zoneId)
    : { zoneId: pageZoneId, place: formatPlace(pageZoneId), isOwn: false };
}

/**
 * Finds the zone in which the times of a sent form were typed. It is the form's own: the person can have moved since.
 *
 * @param form - the form. Without a script the person chose the zone in it.
 * @param zone - the zone of the person now.
 * @returns the zone.
 */
export function readFormZone(form: FormData, zone: IPersonZone): IPersonZone {
  const chosenZone = readText(form, 'chosenZone');
  const zoneId = chosenZone === '' ? readText(form, 'zone') : chosenZone;
  return zoneId === zone.zoneId || !isKnownZone(zoneId) ? zone : toOwnZone(zoneId);
}

/** @returns whose time a form or a list has, such as `Your time: London`. */
export function describeZone({ place, isOwn }: IPersonZone): string {
  return isOwn ? personZoneWords.own(place) : personZoneWords.page(place);
}

/** @returns whose time it is, inside a sentence, such as `your time (London)`. */
export function describeZoneInSentence({ place, isOwn }: IPersonZone): string {
  return isOwn ? personZoneWords.ownInSentence(place) : personZoneWords.pageInSentence(place);
}

/**
 * Says whose times a screen shows.
 *
 * @param zone - the zone of the person.
 * @param pageZoneId - the zone of the page, on a screen whose times readers see too.
 * @returns such as `Times are your time (Kolkata). Readers see them in London time.`
 */
export function describeTimes(zone: IPersonZone, pageZoneId = zone.zoneId): string {
  const times = personZoneWords.times(describeZoneInSentence(zone));
  return formatPlace(pageZoneId) === zone.place
    ? times
    : `${times}${personZoneWords.readersSee(personZoneWords.short(formatPlace(pageZoneId)))}`;
}

/**
 * Draws the list of zones, which only a browser without a script has: nothing else can tell the person's zone there.
 *
 * @param zone - the zone the fields have now.
 * @returns the list.
 */
export function renderZoneChoice({ zoneId }: IPersonZone): SafeHtml {
  const zoneIds = [...new Set([zoneId, 'UTC', ...Intl.supportedValuesOf('timeZone')])].sort();
  const options = zoneIds.map(
    (id) => safeHtml`<option${id === zoneId ? ' selected' : ''}>${id}</option>`,
  );
  return safeHtml`<noscript><div class="zone-choice"><label class="sub-label" for="chosenZone">${personZoneWords.choose}</label><select class="input" id="chosenZone" name="chosenZone">${options}</select></div></noscript>`;
}

/** @returns the attributes by which the admin's script reads typed times as the server will. */
export function renderZoneData({
  page,
  zone,
}: Pick<IIncidentScreenView, 'page' | 'zone'>): SafeHtml {
  return safeHtml` data-zone="${zone.zoneId}" data-page-zone="${page.timeZone}"`;
}

/**
 * Marks a screen that shows a person's own time, so that the admin's script draws it again when the server did not know the
 * zone yet. Leave it out of an answer to a form: that cannot be loaded again.
 *
 * @returns the mark, which nobody sees.
 */
export function renderZoneMarker(): SafeHtml {
  return safeHtml`<template data-own-zone></template>`;
}
