/**
 * The status feed part of `@stainlex/monitor`'s public surface (F50, appendix 2 §G), re-exported whole by
 * `run-history.exports.ts`:
 * the feed's shapes, its key and the reader a status page uses.
 */
export { StatusFeedState } from './enums/status-feed-state.enum.js';
export type { IStatusFeed } from './interfaces/i-status-feed.js';
export type { IStatusFeedCheck } from './interfaces/i-status-feed-check.js';
export type { IStatusFeedOutage } from './interfaces/i-status-feed-outage.js';
export type { IStatusFeedRead } from './interfaces/i-status-feed-read.js';
export {
  statusFeedHostsKept,
  statusFeedLetters,
  statusFeedRecentKept,
  statusFeedSchemaVersion,
} from './constants/status-feed.constant.js';
export { toStatusFeedKey, toStatusFeedPrefix } from './services/run-history-key.function.js';
export { parseStatusFeedText, toStatusFeedText } from './services/status-feed-text.function.js';
