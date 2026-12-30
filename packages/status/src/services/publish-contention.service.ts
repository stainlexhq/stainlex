import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { publishTimes } from '../constants/publish-times.constant.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IPublishRoundOutcome } from '../interfaces/i-publish-round-outcome.js';

/**
 * Starts a publishing pass again when another writer was first (F50, design part 1 §5.1, "Two writers").
 *
 * @remarks
 * A commit is refused only because another one was accepted. So of any number of writers one always gets through, whatever the
 * order of their writes, and nobody waits for anybody.
 */
export class PublishContentionService {
  /**
   * Runs rounds until one settles the pass, five at most.
   *
   * @param publishRound - runs one round. It adds each serial number it takes to the set it is given, which holds those of the
   *   earlier rounds: what these left behind in the store is this pass's own to put right.
   * @returns how the last round ended, with what the team should hear of from all of them. After five rounds that is
   *   `Status/PublishContended`, and the next minute's pass goes on.
   */
  async runRounds(
    publishRound: (ownSerials: Set<number>) => Promise<IPublishRoundOutcome>,
  ): Promise<IPublishOutcome> {
    const ownSerials = new Set<number>();
    const diagnostics: IDiagnostic[] = [];
    for (let round = 1; ; round += 1) {
      const outcome = await publishRound(ownSerials);
      diagnostics.push(...outcome.diagnostics);
      const { isSettled, result, serial } = outcome;
      if (isSettled) return { result, serial, diagnostics };
      if (round === publishTimes.maximumRounds) {
        return { result, serial, diagnostics: [...diagnostics, buildContended()] };
      }
    }
  }
}

/** @returns the alert after the last round. */
function buildContended(): IDiagnostic {
  return {
    code: 'Status/PublishContended',
    severity: DiagnosticSeverity.warning,
    message: `Somebody else published the status page during each of ${String(publishTimes.maximumRounds)} tries, so the newest change may not be public yet. The next minute's pass tries again. If it goes on, look for a second server or a script that publishes to the same store.`,
    location: { spec: null, config: null, surface: null },
    target: null,
    fix: null,
  };
}
