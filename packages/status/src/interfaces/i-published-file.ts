/** One file of the published page as a read gives it (F50, design part 1 §5.1). */
export interface IPublishedFile {
  /** The file's UTF-8 text. */
  text: string;
  /** The store's tag of this version, to pass back as the condition of a replace. */
  entityTag: string;
}
