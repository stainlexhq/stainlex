import {
  ChangeIdReusedException,
  ChangeRefusal,
  ChangeRefusedException,
  type ChangeTargetKind,
  EditedMeanwhileException,
  MomentField,
  MomentOutOfRangeException,
  TargetMissingException,
} from '@stainlex/status';

import { apiRefusalWords } from '../constants/api-refusal-words.constant.js';
import { type RefusalStatus, refusalWords } from '../constants/refusal-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiError } from '../interfaces/i-api-error.js';

/** What helps when a call speaks of a component that a downtime is not about. */
const componentNotPlannedText =
  'Nothing was saved, because `components` names a component that this downtime is not about. To add it, send all its components in `component_ids`.';

/** The keys of the API that a time can come in. */
const momentKeys: Readonly<Record<MomentField, string>> = {
  [MomentField.startedAt]: '`started_at` or `backfill_date`',
  [MomentField.displayAt]: '`display_at` or `resolved_at`',
  [MomentField.scheduledFor]: '`scheduled_for`',
  [MomentField.scheduledUntil]: '`scheduled_until`',
  [MomentField.startDate]: '`start_date`',
};

/**
 * Makes the refusal of a call that can say what is wrong with it.
 *
 * @param status - the HTTP status.
 * @param message - what is wrong, and what helps.
 * @param headers - headers the status needs.
 * @returns the refusal, to throw.
 */
export function createApiRefusal(
  status: RefusalStatus,
  message: string,
  headers: ReadonlyMap<string, string> = new Map(),
): RequestRefusedException {
  return new RequestRefusedException(status, headers, { ...refusalWords[status], text: message });
}

/**
 * Makes the refusal of a call that was sent again after what it wrote had been deleted.
 *
 * @param thing - what it wrote, such as `component`.
 * @returns the refusal, to throw.
 */
export function createDeletedSinceRefusal(thing: string): RequestRefusedException {
  return createApiRefusal(
    404,
    `This ${thing} was made and then deleted. To make another one, send the call with a new Idempotency-Key.`,
  );
}

/** @returns why a change is refused, with the keys of the API where a script's author needs them. */
function describeRefusal(error: ChangeRefusedException): string {
  if (error instanceof MomentOutOfRangeException) {
    return `Nothing was saved, because ${momentKeys[error.field]} is not in the years 2000 to 2100.`;
  }
  return error.refusal === ChangeRefusal.componentNotInDowntime
    ? componentNotPlannedText
    : error.message;
}

/**
 * Turns what a call threw into the answer it gets.
 *
 * @param error - what the call threw.
 * @param resource - what the address of the call names.
 * @returns the refusal; the error itself when it is no refusal, which the handler reports.
 * @remarks
 * 404 and 422 are the ones the [reference](https://developer.statuspage.io/) has (retrieved 2026-12-29). A page that other
 * changes kept busy answers 429, because that is what a script sends again by itself.
 */
export function toApiRefusal(error: unknown, resource: ChangeTargetKind): unknown {
  if (error instanceof TargetMissingException) {
    return createApiRefusal(error.targetKind === resource ? 404 : 422, error.message);
  }
  if (error instanceof ChangeRefusedException) {
    return createApiRefusal(422, describeRefusal(error));
  }
  if (error instanceof ChangeIdReusedException) {
    return createApiRefusal(422, error.message);
  }
  if (error instanceof EditedMeanwhileException) {
    return createApiRefusal(429, error.message, new Map([['Retry-After', '1']]));
  }
  return error;
}

/**
 * Makes the body of a refused call.
 *
 * @param refusal - the refusal.
 * @returns the body. The words for a page, which speak of screens, become the API's own.
 */
export function toApiError({ status, words }: RequestRefusedException): IApiError {
  if (words === refusalWords[status]) {
    return { message: apiRefusalWords[status] };
  }
  return { message: [words.text, words.command ?? []].flat().join(' ') };
}
