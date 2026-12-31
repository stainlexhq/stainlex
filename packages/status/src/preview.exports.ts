/**
 * The public surface `@stainlex/status/preview`: the rules by which the public page draws an event and by which typed times
 * are read, for the script of the admin, which shows both while somebody types (F50, look guide §6, `.preview`, and §8.1).
 * It imports nothing that a browser lacks.
 */
export { drawMarkdown } from './services/draw-markdown.function.js';
export { ComponentStatus } from './enums/component-status.enum.js';
export { IncidentImpact } from './enums/incident-impact.enum.js';
export { resolveIncidentState } from './services/event-state.function.js';
export { PageTimeService } from './services/page-time.service.js';
export { LocalTimeService } from './services/local-time.service.js';
export { TypedWindowService } from './services/typed-window.service.js';
export { WindowReadBackService } from './services/window-read-back.service.js';
export {
  describeRepeatedTime,
  describeSkippedTime,
} from './services/describe-clock-change.function.js';
export { YearlessDay } from './enums/yearless-day.enum.js';
export type { IReadMoment } from './interfaces/i-read-moment.js';
export type { ITypedMoment } from './interfaces/i-typed-moment.js';
export type { TypedMomentReading } from './interfaces/i-typed-moment-reading.js';
export type { TypedWindowReading } from './interfaces/i-typed-window-reading.js';
export { TypedWindowOutcome } from './enums/typed-window-outcome.enum.js';
export { WindowField } from './enums/window-field.enum.js';
export type { ITypedWindow } from './interfaces/i-typed-window.js';
export type { IReadWindow } from './interfaces/i-read-window.js';
export type { IWindowMoment } from './interfaces/i-window-moment.js';
export type { IWindowQuestion } from './interfaces/i-window-question.js';
export type { IRepeatedTimeWords, ISkippedTimeWords } from './interfaces/i-clock-change-words.js';
export { pageWords } from './constants/page-words.constant.js';
export { downtimeFormWords } from './constants/downtime-form-words.constant.js';
export { clockTimes } from './constants/clock-times.constant.js';
export { isReminderAfterNews } from './constants/reminder-after-news.constant.js';
export type { IDowntimeTelling } from './interfaces/i-downtime-steps.js';
export { downtimeLengths } from './constants/downtime-lengths.constant.js';
export { DowntimeWindowService } from './services/downtime-window.service.js';
export {
  buildUsualMessage,
  describeOverlap,
  describePassedStart,
  formatWindow,
  joinNames,
} from './services/downtime-texts.function.js';
export type { IDowntimeWindowReading } from './interfaces/i-downtime-window-reading.js';
export type { ITypedDowntimeWindow } from './interfaces/i-typed-downtime-window.js';
