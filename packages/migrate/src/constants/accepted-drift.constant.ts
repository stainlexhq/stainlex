import { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';
import type { IAcceptedDriftMeaning } from '../interfaces/i-accepted-drift-meaning.js';

/** The code raised once for all the accepted differences of an adoption (F4, repo adoption §4). */
export const acceptedSurfaceDriftCode = 'Adoption/AcceptedSurfaceDrift';

/** The part of the migration guide that says what to do about each kind that can break code. */
export const acceptedDriftGuideUrl =
  'https://github.com/stainlexhq/stainlex/blob/main/docs/cli/quickstarts/migrate-from-stainless.md#what-can-break-your-users-code';

/**
 * What each accepted kind means for the users of the SDK, in the order the report lists them: the
 * four of D279 first. The words are stainlex's own.
 */
export const acceptedDriftMeanings: readonly IAcceptedDriftMeaning[] = [
  {
    kind: AcceptedDriftKind.errorRequestId,
    canBreakCode: true,
    meaning:
      "Can break code that builds an error of the SDK by hand, or that has an error class of its own with a `requestID` of another type: the SDK's errors now have a `requestID`",
  },
  {
    kind: AcceptedDriftKind.promiseRequestId,
    canBreakCode: true,
    meaning:
      "Can break code that builds the SDK's own `APIPromise` by hand for any type `T`: its value now also has `_request_id`",
  },
  {
    kind: AcceptedDriftKind.sendingType,
    canBreakCode: true,
    meaning:
      'Can break code that writes a field the API marks as read-only, or reads it back, in what it sends: requests now name a type for sending, whose name ends in `Param` and which has no such field',
  },
  {
    kind: AcceptedDriftKind.streamOptions,
    canBreakCode: true,
    meaning:
      'Can break code that has a stream class of its own whose `__init__` takes only the old arguments: the SDK now passes `options` too',
  },
  {
    kind: AcceptedDriftKind.optionalArgument,
    canBreakCode: false,
    meaning:
      'Breaks no call: these take more than before, a new optional argument or setting, or a wider type',
  },
  {
    kind: AcceptedDriftKind.addition,
    canBreakCode: false,
    meaning: 'Breaks no code: these names are new, and no old name changed',
  },
  {
    kind: AcceptedDriftKind.compatible,
    canBreakCode: false,
    meaning: 'Breaks no code: code written for the old form works with the new one',
  },
];
