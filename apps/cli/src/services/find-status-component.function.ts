import {
  type ComponentStatus,
  componentStatusesFromWorst,
  type IClaimedStatus,
  type ISiteComponent,
} from '@stainlex/status';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';

/** How many components a refusal names. */
const namedCount = 8;

/** How much of two names must be the same for one to be near the other. */
const nearShare = 0.4;

/**
 * Finds a component by what a person typed: its name in any case, such as `payments-api` for "Payments API", or its id.
 *
 * @param typed - the name or the id.
 * @param components - the components of the page.
 * @returns the component.
 * @throws {StatusCommandRefusedException} when there is none, with the near ones, or with all when none is near; or when
 *   several have the name.
 */
export function findStatusComponent(
  typed: string,
  components: readonly ISiteComponent[],
): ISiteComponent {
  const { refusals } = statusCommandWords;
  const byId = components.find(({ id }) => id === typed);
  if (byId !== undefined) return byId;
  const wanted = toPlainName(typed);
  const [first, ...others] = components.filter(({ name }) => toPlainName(name) === wanted);
  if (first === undefined) {
    throw new StatusCommandRefusedException(
      components.length === 0
        ? refusals.noComponents
        : refusals.componentUnknown(typed, listNearNames(wanted, components)),
    );
  }
  if (others.length > 0) {
    const ids = [first, ...others].map(({ id, name }) => `${id} (${name})`).join(', ');
    throw new StatusCommandRefusedException(refusals.componentAmbiguous(typed, ids));
  }
  return first;
}

/**
 * Reads every `--component <name=status>`.
 *
 * @param typed - the values. Of two about the same component the last one counts.
 * @param components - the components of the page.
 * @returns what is said of which component.
 * @throws {StatusCommandRefusedException} for a component or a status that is not there.
 */
export function readStatusClaims(
  typed: readonly string[],
  components: readonly ISiteComponent[],
): IClaimedStatus[] {
  const claims = typed.map((text) => {
    const place = text.lastIndexOf('=');
    if (place === -1) {
      // The name is looked at first, so that both are put right in one go.
      findStatusComponent(text, components);
      const { statusMissing } = statusCommandWords.refusals;
      throw new StatusCommandRefusedException(statusMissing(text, listStatuses()));
    }
    const { id } = findStatusComponent(text.slice(0, place).trim(), components);
    return [id, readComponentStatus(text.slice(place + 1))] as const;
  });
  return [...new Map(claims)].map(([id, status]) => ({ id, status }));
}

/**
 * Reads a status, such as `major_outage`, `Major outage` or only `major`.
 *
 * @param typed - what was typed.
 * @returns the status.
 * @throws {StatusCommandRefusedException} when it is not the beginning of exactly one.
 */
export function readComponentStatus(typed: string): ComponentStatus {
  const wanted = toPlainName(typed);
  const matches = componentStatusesFromWorst.filter(
    (status) => wanted !== '' && toPlainName(status).startsWith(wanted),
  );
  const [status] = matches;
  if (status !== undefined && matches.length === 1) return status;
  const { statusUnknown } = statusCommandWords.refusals;
  throw new StatusCommandRefusedException(statusUnknown(typed.trim(), listStatuses()));
}

/** @returns the statuses as they are typed. */
function listStatuses(): string {
  return componentStatusesFromWorst.join(', ');
}

/** @returns the names near to what was typed, the nearest first; the first ones of the page when none is near. */
function listNearNames(wanted: string, components: readonly ISiteComponent[]): string {
  const near = components
    .map(({ name }) => ({ name, share: compareNames(wanted, toPlainName(name)) }))
    .filter(({ share }) => share >= nearShare)
    .sort((one, other) => other.share - one.share);
  const names = (near.length > 0 ? near : components).map(({ name }) => name);
  const others = names.length - namedCount;
  return `${names.slice(0, namedCount).join(', ')}${others > 0 ? ` and ${String(others)} more` : ''}`;
}

/** @returns how many of the letter pairs of the shorter name are in the other one, from 0 to 1. */
function compareNames(one: string, other: string): number {
  const [shorter = [], longer = []] = [listPairs(one), listPairs(other)].sort(
    (first, second) => first.length - second.length,
  );
  const shared = shorter.filter((pair) => longer.includes(pair)).length;
  return shorter.length === 0 ? 0 : shared / shorter.length;
}

/** @returns every two letters that stand side by side. */
function listPairs(name: string): string[] {
  return Array.from({ length: Math.max(0, name.length - 1) }, (_, place) =>
    name.slice(place, place + 2),
  );
}

/** @returns a name with nothing but its letters and digits, in small letters, and one dash between its words. */
function toPlainName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}
