/** What is known of a disk. */
export interface IHostDiskState {
  /** How much of it is free, in bytes. */
  freeBytes: number;
  /** What kind of network disk it is, such as `NFS`; `null` for a disk of the machine. */
  networkKind: string | null;
}

/** Looks at the disk that the status database is on, for `status doctor` (F50, design part 1 §4.1 and part 3 §16.1). */
export interface IHostDisk {
  /** @returns how it is now; rejects when its folder is not there or may not be read. */
  read(): Promise<IHostDiskState>;
}
