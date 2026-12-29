/**
 * What `createStatusRunnersModule` gives (F50, design part 1 §3).
 *
 * @remarks
 * It carries no member of its own yet: the adapters join it task by task, from 1722.
 */
export interface IStatusRunnersModule {
  /** The module's marker; adapters replace it as they land. */
  readonly adapters: readonly never[];
}
