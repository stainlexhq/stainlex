/**
 * What `createStatusServerModule` gives (F50, design part 1 §3).
 *
 * @remarks
 * It carries no member of its own yet: the services join it task by task, from 1745.
 */
export interface IStatusServerModule {
  /** The module's marker; services replace it as they land. */
  readonly services: readonly never[];
}
