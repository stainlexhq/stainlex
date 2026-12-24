/**
 * What an importer says about one source item it cannot map, or maps with loss (M19 design
 * appendix §6.2).
 */
export interface IImportFindingRequest {
  /** The sentence, naming the item and what happens to it. */
  message: string;
  /** The source file the item is in, absolute and POSIX, or `null` for a spec annotation. */
  file: string | null;
  /** The 1-based line of the item in the file, or `null` when it has none. */
  line: number | null;
  /** The JSON pointer of the spec object that carries a spec annotation, or `null` for a file item. */
  specPointer: string | null;
  /** The vendor document the mapping follows, so `detail` can cite it. */
  source: string;
  /** What the user does about it; `null` takes the code's standard sentence. */
  fix: string | null;
}
