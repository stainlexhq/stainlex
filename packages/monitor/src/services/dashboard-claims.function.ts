import { alertClaimsKept } from '../constants/quorum.constant.js';
import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IDashboardCheck } from '../interfaces/i-dashboard-check.js';
import type { IDashboardSummarySource } from '../interfaces/i-dashboard-summary-source.js';

/**
 * Reads the newest quorum claims of every check the dashboard shows (F48 M17, design 2 §7.5: which location sent each
 * change, and when), once per `--history` store, since every location of a store shares its claims.
 *
 * @param sources - the summaries shown, each with its store.
 * @param checkNames - the checks shown.
 * @returns each check's newest `alertClaimsKept` claims over every store, newest first; none for a check whose claims
 *   cannot be read or that has none, so the page is written without them. Never rejects.
 */
export async function readDashboardClaims(
  sources: readonly IDashboardSummarySource[],
  checkNames: readonly string[],
): Promise<Map<string, IAlertClaim[]>> {
  const stores = [...new Map(sources.map(({ history, store }) => [history, store])).values()];
  const lists = await Promise.all(
    checkNames.map(async (name) => {
      const reads = await Promise.all(
        stores.map((store) => store.readClaims(name, alertClaimsKept).catch(() => [])),
      );
      const bySeq = new Map(reads.flat().map((claim) => [claim.seq, claim]));
      const newest = [...bySeq.values()]
        .sort((left, right) => right.seq - left.seq)
        .slice(0, alertClaimsKept);
      return [name, newest] as const;
    }),
  );
  return new Map(lists);
}

/**
 * A check with its claims: the open incident is the newest claim's when it is an `open` one, and the summaries'
 * `openClaim` when no claim could be read.
 *
 * @param check - the check, merged from the summaries.
 * @param claims - its newest claims, newest first.
 * @returns the check with `claims` and `openClaim` set.
 */
export function applyDashboardClaims(
  check: IDashboardCheck,
  claims: readonly IAlertClaim[],
): IDashboardCheck {
  const [newest] = claims;
  if (newest === undefined) {
    return check;
  }
  const openClaim = newest.kind === AlertClaimKind.open ? newest.seq : null;
  return { ...check, claims: [...claims], openClaim };
}
