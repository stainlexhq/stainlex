import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';

/**
 * Tells whether a line shows a state that somebody must have read just now.
 *
 * @param line - a line of the list.
 * @returns false for a link without a state, and for a page of which nothing is known.
 */
export function isStateKnown({ state }: Pick<ISiteLinkedPage, 'state'>): boolean {
  return state !== null && state !== LinkedPageState.unknown;
}

/**
 * Takes the states of other status pages off a page that is written without the admin (F50, hub design H5): only the admin
 * reads them, so nobody knows them any more.
 *
 * @param model - the published model.
 * @param lastReadMs - when the admin last confirmed the page; `null` when nobody can tell.
 * @returns the model with every such state unknown since then. What was unknown before keeps its time, so the second command says
 *   the same as the first. The same model when it shows no state.
 */
export function forgetLinkedStates(model: ISiteModel, lastReadMs: number | null): ISiteModel {
  if (!model.linkedPages.some(isStateKnown)) return model;
  return {
    ...model,
    changedAtMs: Math.max(model.changedAtMs, lastReadMs ?? 0),
    linkedPages: model.linkedPages.map((line) =>
      isStateKnown(line)
        ? {
            ...line,
            ...{ state: LinkedPageState.unknown, sinceMs: lastReadMs, stateBefore: line.state },
          }
        : line,
    ),
  };
}
