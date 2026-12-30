import type { LogLine } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { ISubscriberHandlerOptions } from './i-subscriber-handler-options.js';
import type { RateLimitService } from '../services/rate-limit.service.js';

/** What the limits against abuse work with (F50, design part 2 §10.1). */
export interface ISignUpLimitParts extends Pick<
  ISubscriberHandlerOptions,
  'alerts' | 'runAfterAnswer'
> {
  /** Keeps the counts. */
  rateLimits: Pick<RateLimitService, 'count' | 'isWithinRate'>;
  /** The only source of now. */
  clock: IClock;
  /** Told, in one line, that sign-up is paused. */
  reportFailure: (line: LogLine) => void;
}
