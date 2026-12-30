import { IncidentState } from '@stainlex/status';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';

/** The states of an incident that is not over. */
const openStates: readonly IncidentState[] = [
  IncidentState.investigating,
  IncidentState.identified,
  IncidentState.monitoring,
];

/**
 * Reads the state of an incident that is not over.
 *
 * @param typed - `--state`; without it an incident is `investigating`.
 * @returns the state.
 * @throws {StatusCommandRefusedException} for any other word.
 */
export function readOpenState(typed: string = IncidentState.investigating): IncidentState {
  const state = openStates.find((open) => String(open) === typed.trim().toLowerCase());
  if (state !== undefined) return state;
  const { stateUnknown } = statusCommandWords.refusals;
  throw new StatusCommandRefusedException(stateUnknown(typed, openStates.join(', ')));
}
