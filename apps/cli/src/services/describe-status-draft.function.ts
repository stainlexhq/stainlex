import type { IApiIncident, IApiIncidentChangeResult } from '@stainlex/core';
import { toShellLine } from '@stainlex/status';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { statusCommandWords } from '../constants/status-command-words.constant.js';

/** The two decisions about a draft. */
export type DraftVerb = 'publish' | 'dismiss';

/**
 * Says what a dry run of a decision about a draft would do.
 *
 * @param verb - the decision.
 * @param draft - the draft.
 * @param body - what would be sent with it; `null` for nothing.
 * @returns the lines.
 */
export function describeDraftPlan(
  verb: DraftVerb,
  draft: IApiIncident,
  body: object | null,
): string[] {
  const { sent, wouldDismiss, wouldPublish } = statusAdminWords;
  return [
    verb === 'publish' ? wouldPublish : wouldDismiss,
    ...[`  ${draft.id}  ${draft.name}`, ...listDraftText(draft)],
    ...(body === null ? [] : [sent(JSON.stringify(body))]),
  ];
}

/**
 * Says what came of a decision about a draft, and how to go on.
 *
 * @param verb - the decision.
 * @param incident - the draft as it is now.
 * @param adminArguments - what names the same admin.
 * @returns the lines.
 */
export function describeDraftDecision(
  verb: DraftVerb,
  incident: IApiIncident & Partial<IApiIncidentChangeResult>,
  adminArguments: readonly string[],
): string[] {
  if (verb === 'dismiss') return [statusAdminWords.dismissed];
  const { id, name, publishing_problem: problem = null, shortlink } = incident;
  const toLine = (...words: readonly string[]): string =>
    `  ${toShellLine('stainlex', 'status', 'incident', ...words, ...adminArguments)}`;
  return [
    problem === null
      ? statusAdminWords.saved(shortlink ?? '')
      : statusAdminWords.savedOnly(problem),
    ...[`  ${name}`, ...listDraftText(incident)],
    ...[statusAdminWords.told(incident.people_told), statusCommandWords.next],
    toLine('update', id, '--message', 'What readers should know now'),
    toLine('resolve', id),
  ];
}

/**
 * Lists the newest text of a draft.
 *
 * @param draft - the draft.
 * @returns the lines, a little to the right; none without a text.
 */
export function listDraftText({ incident_updates: updates }: IApiIncident): string[] {
  const text = updates[0]?.body ?? '';
  return text === '' ? [] : [`    ${text.replaceAll('\n', '\n    ')}`];
}
