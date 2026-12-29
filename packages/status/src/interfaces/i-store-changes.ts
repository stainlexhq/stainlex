/** What a publishing pass would do to a store (F50, design appendix §C, `publish --dry-run`). */
export interface IStoreChanges {
  /** The keys of the files it would write, in their order. */
  writtenKeys: string[];
  /** The keys of the files it would delete, in their order. */
  deletedKeys: string[];
}
