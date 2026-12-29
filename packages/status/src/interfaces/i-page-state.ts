/** The states that have a mark (F50, look guide §7), as the class names `state-<name>` spell them. */
export type PageState =
  | 'ok'
  | 'degraded'
  | 'partial'
  | 'major'
  | 'maintenance'
  | 'scheduled'
  | 'unknown';
