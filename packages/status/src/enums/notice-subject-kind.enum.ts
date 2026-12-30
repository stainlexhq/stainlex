/** What a notice is about (F50, appendix §A): the values of the `subjectKind` column of `notice`. */
export enum NoticeSubjectKind {
  /** An incident or a planned downtime. */
  incident = 'incident',
  /** A component, whose status changed without an incident. */
  component = 'component',
  /** One subscription, of which its own subscriber is told. */
  subscriber = 'subscriber',
  /** A line of the list of other status pages (hub design H9); built ahead, since a CHECK cannot change later. */
  linkedPage = 'linkedPage',
}
