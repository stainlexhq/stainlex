import { apiKeyRules } from '../constants/api-key-rules.constant.js';
import { peopleTextLimits } from '../constants/people-text-limits.constant.js';
import { peopleWords } from '../constants/people-words.constant.js';
import { ApiKeyScope } from '../enums/api-key-scope.enum.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { IFormReading } from '../interfaces/i-form-reading.js';
import type { IListedMember } from '../interfaces/i-listed-member.js';
import type { INewApiKey } from '../interfaces/i-new-api-key.js';
import type { INewMember } from '../interfaces/i-new-member.js';
import type { IPeopleView } from '../interfaces/i-people-view.js';
import type { ITypedForm } from '../interfaces/i-typed-form.js';
import { listLiveKeys } from './api-key.service.js';
import { toEmailAddress } from './email-address.function.js';
import { isScopeBeyondRole } from './route-permission.function.js';
import { readText } from './sent-form.function.js';

const { errors: words } = peopleWords;

/** @returns the texts of some fields, by name. */
function readTexts(form: FormData, names: readonly string[]): ReadonlyMap<string, string> {
  return new Map(names.map((name) => [name, readText(form, name)]));
}

/** @returns a name that fits; `null` when it is empty or too long. */
function readName(form: FormData, field: string): string | null {
  const name = readText(form, field);
  return name === '' || name.length > peopleTextLimits.name ? null : name;
}

/** @returns the errors of the fields whose value does not fit, by name. */
function collectErrors(
  fields: ReadonlyArray<readonly [string, string | number | null, string]>,
): ITypedForm['errors'] {
  return new Map(
    fields.filter(([, value]) => value === null).map(([name, , error]) => [name, error]),
  );
}

/**
 * Reads the role a form gives somebody.
 *
 * @param form - the form as sent.
 * @returns the role; `null` for a word that is none.
 */
export function readRole(form: FormData): MemberRole | null {
  const text = readText(form, 'role');
  return Object.values(MemberRole).find((role) => String(role) === text) ?? null;
}

/**
 * Reads the form that adds a person.
 *
 * @param form - the form as sent.
 * @returns the person, or what does not fit.
 */
export function readMemberForm(form: FormData): IFormReading<INewMember> {
  const name = readName(form, 'name');
  const email = toEmailAddress(readText(form, 'email'));
  const role = readRole(form);
  const errors = collectErrors([
    ['name', name, words.name],
    ['email', email, words.email],
    ['role', role, words.choice],
  ]);
  const typed = { values: readTexts(form, ['name', 'email', 'role']), errors };
  const isWhole = name !== null && email !== null && role !== null;
  return { typed, value: isWhole ? { name, email, role } : null };
}

/**
 * Reads the form that changes what somebody is called.
 *
 * @param form - the form as sent.
 * @returns the name, or that it does not fit.
 */
export function readNameForm(form: FormData): IFormReading<string> {
  const value = readName(form, 'name');
  const errors = collectErrors([['name', value, words.name]]);
  return { typed: { values: readTexts(form, ['name']), errors }, value };
}

/**
 * Reads the form that makes an API key.
 *
 * @param form - the form as sent.
 * @returns the key that is wanted, or what does not fit.
 */
export function readKeyForm(form: FormData): IFormReading<INewApiKey> {
  const name = readName(form, 'keyName');
  const scopeText = readText(form, 'scope');
  const scope = Object.values(ApiKeyScope).find((value) => String(value) === scopeText) ?? null;
  const daysText = readText(form, 'lifetimeDays');
  // Only the lifetimes on offer: a number from the form could be longer than a year.
  const lifetimeDays =
    apiKeyRules.lifetimesInDays.find((days) => String(days) === daysText) ?? null;
  const errors = collectErrors([
    ['keyName', name, words.name],
    ['scope', scope, words.choice],
    ['lifetimeDays', lifetimeDays, words.choice],
  ]);
  const typed = { values: readTexts(form, ['keyName', 'scope', 'lifetimeDays']), errors };
  const isWhole = name !== null && scope !== null && lifetimeDays !== null;
  return { typed, value: isWhole ? { name, scope, lifetimeDays } : null };
}

/**
 * Finds the keys that end with a change to who made them.
 *
 * @param form - the sent form.
 * @param view - the keys, and the time.
 * @param person - the person.
 * @param newRole - the role they get, which ends only the keys that can do more; `null` to end them all.
 * @returns the ids of those that still work; none without the tick.
 */
export function listTickedKeyIds(
  form: FormData,
  view: IPeopleView,
  { id: makerId }: IListedMember,
  newRole: MemberRole | null,
): string[] {
  return readText(form, 'endKeys') === 'on'
    ? listLiveKeys(view, makerId)
        .filter(({ scope }) => newRole === null || isScopeBeyondRole(scope, newRole))
        .map(({ id }) => id)
    : [];
}
