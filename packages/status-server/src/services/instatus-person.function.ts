import type { IInstatusSubscriber } from '../interfaces/i-instatus-subscriber.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import type { StagedSubscriber } from '../interfaces/i-staged-documents.js';

/** Where somebody is told; without any, in a way of which Instatus gives no address, such as Slack. */
type PersonPlace = Pick<StagedSubscriber, 'id' | 'mode'> &
  Partial<Pick<StagedSubscriber, 'email' | 'endpoint' | 'phone_number'>>;

/** What the id of somebody ends with here who is told by text message, or by webhook, beside or instead of by email. */
const [phoneSuffix, webhookSuffix] = ['sms', 'webhook'];

const suffixPattern = new RegExp(`(?:${phoneSuffix}|${webhookSuffix})$`);

/** @returns an address, `null` for none, and `undefined` for what is no address at all. */
function readAddress(value: JsonValue | undefined): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return typeof value === 'string' ? value.trim() : undefined;
}

/** @returns whether a value says yes or no, and not something that only looks like it. */
function isYesOrNo(value: JsonValue | undefined): value is boolean {
  return typeof value === 'boolean';
}

/** @returns a time; `null` for none, and for what is no time: nobody stays behind for it. */
function readTimeOrNull(value: JsonValue | undefined): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** @returns the ids of what somebody chose, which the reference gives as texts and its examples as objects; else `null`. */
function readChosenIds(value: JsonValue | undefined): readonly string[] | null {
  if (!Array.isArray(value)) return null;
  const ids = (value as readonly JsonValue[]).map((one) =>
    typeof one === 'object' && one !== null && 'id' in one ? one.id : one,
  );
  return ids.every((id) => typeof id === 'string' && id !== '') ? (ids as string[]) : null;
}

/**
 * Checks a row of the list of subscribers. **This is the one place that knows what Instatus gives of a person.**
 *
 * @param row - the row.
 * @returns the person; `null` when anything is not as the reference says, since a guess could write to somebody who said no.
 */
export function readInstatusSubscriber(
  row: IJsonObject & { readonly id: string },
): IInstatusSubscriber | null {
  const { all, approved, confirmed, id } = row;
  const [email, phone, webhook] = [row.email, row.phone, row.webhook].map(readAddress);
  const componentIds = readChosenIds(row.components);
  if (email === undefined || phone === undefined || webhook === undefined) return null;
  if (!isYesOrNo(all) || !isYesOrNo(approved) || !isYesOrNo(confirmed)) return null;
  if (componentIds === null) return null;
  const listedAt = readTimeOrNull(row.createdAt);
  return { id, email, phone, webhook, confirmed, approved, all, listedAt, componentIds };
}

/** @returns each way in which somebody is told. An id says which way it is, so that it stays when another one is added there. */
function listPlaces({ email, id, phone, webhook }: IInstatusSubscriber): readonly PersonPlace[] {
  const places: PersonPlace[] = [
    ...(email === null ? [] : [{ id, mode: 'email', email }]),
    ...(phone === null ? [] : [{ id: `${id}${phoneSuffix}`, mode: 'sms', phone_number: phone }]),
    ...(webhook === null
      ? []
      : [{ id: `${id}${webhookSuffix}`, mode: 'webhook', endpoint: webhook }]),
  ];
  return places.length === 0 ? [{ id, mode: 'chat' }] : places;
}

/**
 * Makes what the staging table keeps of somebody at Instatus.
 *
 * @param person - the person.
 * @param readAt - when the list is read, as ISO 8601 writes it: that is the day of the proof.
 * @returns one for each way in which they are told; none for whoever is not told there.
 */
export function toStagedInstatusPeople(
  person: IInstatusSubscriber,
  readAt: string,
): readonly StagedSubscriber[] {
  if (!person.confirmed || !person.approved) return [];
  const { all, componentIds, listedAt } = person;
  // Whoever has both the whole page and a choice gets the choice: that can only be less.
  const components = all && componentIds.length === 0 ? null : [...componentIds];
  return listPlaces(person).map((place) => ({
    ...{ email: null, endpoint: null, phone_country: null, phone_number: null },
    ...{ created_at: readAt, quarantined_at: null, components },
    ...(listedAt === null ? {} : { listed_at: listedAt }),
    ...{ display_phone_number: place.phone_number ?? null },
    ...place,
  }));
}

/**
 * Finds which row of the list something in the staging table is of: a person can be told in several ways.
 *
 * @param stagedId - the id in the staging table.
 * @returns the id there.
 */
export function toInstatusPersonId(stagedId: string): string {
  return stagedId.replace(suffixPattern, '');
}
