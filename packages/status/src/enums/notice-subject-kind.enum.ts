/** What a notice is about (F50, appendix §A): the values of the `subjectKind` column of `notice`. */
export enum NoticeSubjectKind {
  /** An incident or a planned downtime. */
  incident = 'incident',
  /** A component, whose status changed without an incident. */
  component = 'component',
  /** One subscription, of which its own subscriber is told. */
  subscriber = 'subscriber',
}
