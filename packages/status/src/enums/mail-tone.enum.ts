/** The colour of the mark before the state word of a mail (F50, task 1792; look guide §7): the same news colours as the page. */
export enum MailTone {
  /** It works again, or the work is done. */
  ok = 'ok',
  /** Degraded performance. */
  degraded = 'degraded',
  /** Partial outage. */
  partial = 'partial',
  /** Major outage. */
  major = 'major',
  /** Planned work, which is no trouble. */
  maintenance = 'maintenance',
  /** Cancelled, or nothing to say. */
  unknown = 'unknown',
}
