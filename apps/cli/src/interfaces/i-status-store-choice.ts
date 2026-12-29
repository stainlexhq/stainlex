/** Which store a command without the admin writes to (F50, design appendix §C). */
export interface IStatusStoreChoice {
  /** The store, as `--store` or `status.yml` names it. */
  storeAddress: string;
  /** The absolute folder that a store such as `./page` is in. */
  directory: string;
  /** What names the same store in another command: `--store …`, `--config …`, or nothing. */
  storeArguments: readonly string[];
}
