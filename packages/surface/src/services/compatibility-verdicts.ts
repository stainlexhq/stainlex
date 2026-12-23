import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';

/** The verdicts from the mildest to the worst; a change with several facts takes the worst. */
const verdictsByRank = [
  CompatibilityVerdict.neutral,
  CompatibilityVerdict.additive,
  CompatibilityVerdict.breaking,
];

/**
 * Takes the worst of several verdicts.
 *
 * @param verdicts - the verdicts of one change's facts.
 * @returns the worst; `neutral` for none.
 */
export function takeWorst(verdicts: readonly CompatibilityVerdict[]): CompatibilityVerdict {
  const worstRank = Math.max(0, ...verdicts.map((verdict) => verdictsByRank.indexOf(verdict)));
  return verdictsByRank[worstRank] ?? CompatibilityVerdict.breaking;
}

/**
 * Takes the mildest of several verdicts: the best a caller can hope for among alternatives.
 *
 * @param verdicts - the verdicts of the alternatives.
 * @returns the mildest; `breaking` for none, since nothing then matches.
 */
export function takeBest(verdicts: readonly CompatibilityVerdict[]): CompatibilityVerdict {
  const bestRank = Math.min(
    verdictsByRank.length - 1,
    ...verdicts.map((verdict) => verdictsByRank.indexOf(verdict)),
  );
  return verdictsByRank[bestRank] ?? CompatibilityVerdict.breaking;
}
