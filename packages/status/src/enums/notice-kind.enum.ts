/** What a notice says (F50, appendix §A): the values of the `kind` column of `notice`. */
export enum NoticeKind {
  /** An update of an incident or a downtime. */
  update = 'update',
  /** A downtime is about to start. */
  reminder = 'reminder',
  /** The report on an incident was published. */
  postmortem = 'postmortem',
  /** A component has another status, without an incident. */
  statusChange = 'statusChange',
  /** Asks a new subscriber to confirm. */
  confirm = 'confirm',
  /** Gives a subscriber the link to their own subscription. */
  manage = 'manage',
  /** The first message to a new subscriber's channel, which shows that it works. */
  welcomeTest = 'welcomeTest',
}
