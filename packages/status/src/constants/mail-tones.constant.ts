import { ComponentStatus } from '../enums/component-status.enum.js';
import { MailTone } from '../enums/mail-tone.enum.js';

/** The tone of the mark for the worst status an open incident claims for a component (look guide §7: an open incident takes the mark of its worst component). */
export const mailTonesByStatus: Readonly<Record<ComponentStatus, MailTone>> = {
  [ComponentStatus.majorOutage]: MailTone.major,
  [ComponentStatus.partialOutage]: MailTone.partial,
  [ComponentStatus.degradedPerformance]: MailTone.degraded,
  [ComponentStatus.underMaintenance]: MailTone.maintenance,
  [ComponentStatus.operational]: MailTone.ok,
};
