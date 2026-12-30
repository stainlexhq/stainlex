import { downtimeWords } from '../constants/downtime-words.constant.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { draftTitle, draftClear } = downtimeWords.add;

/** @returns the name under which the browser keeps the form that reports a problem, for one person. */
export function toReportDraftName({ member }: IIncidentScreenView): string {
  return `incident ${member.id}`;
}

/** @returns the name under which the browser keeps an update of an incident that is being written, for one person. */
export function toIncidentDraftName({ member }: IIncidentScreenView, incidentId: string): string {
  return `incident update ${incidentId} ${member.id}`;
}

/** @returns the name under which the browser keeps the postmortem of an incident that is being written, for one person. */
export function toPostmortemDraftName({ member }: IIncidentScreenView, incidentId: string): string {
  return `postmortem ${incidentId} ${member.id}`;
}

/**
 * Makes the attributes by which the admin's script keeps what is typed into a form, in the browser alone.
 *
 * @param name - the name of the draft.
 * @param isFresh - whether nobody has sent the form yet, so that an earlier text may come back into it.
 * @returns the attributes.
 */
export function renderDraftData(name: string, isFresh: boolean): SafeHtml {
  return safeHtml` data-draft="${name}"${isFresh ? ' data-draft-fresh' : ''}`;
}

/** @returns the line that the script shows when an earlier text is back, with the way to begin anew. */
export function renderDraftNote(): SafeHtml {
  return safeHtml`<div class="message draft-note" data-draft-note role="status" hidden><p><b>${draftTitle}</b></p><button class="button button-secondary button-small" type="button" data-draft-clear>${draftClear}</button></div>`;
}

/** @returns the mark by which the script forgets a draft whose form did its work. */
export function renderSentDraft(name: string): SafeHtml {
  return safeHtml`<template data-draft-done="${name}"></template>`;
}
