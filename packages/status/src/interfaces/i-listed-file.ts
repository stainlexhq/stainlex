/** One file of the published page as a listing names it (F50, design part 1 §5.1). */
export interface IListedFile {
  /** The file's full key, such as `incidents/k3j9x2m1q8zp`. */
  key: string;
  /** The store's tag of this version, as a read or a write of the file gives it. */
  entityTag: string;
  /** When the file was last written; publishing deletes a file no page needs once it is over a day old. */
  modifiedAt: Date;
  /** How many bytes it has, so that a reader can leave a file alone that is too large. */
  sizeBytes: number;
}
