/** One file of the published page as a listing names it (F50, design part 1 §5.1). */
export interface IListedFile {
  /** The file's full key, such as `incidents/k3j9x2m1q8zp`. */
  key: string;
  /** The store's tag of this version, as a read or a write of the file gives it. */
  entityTag: string;
}
