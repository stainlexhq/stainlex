/** What a sync removes from the owned prefixes before it writes (ruling R38). */
export interface IOwnedCleanup {
  /** The unchanged files an earlier build wrote and this one does not, from the output root, in path order. */
  filePaths: readonly string[];
  /** The directories this build puts nothing in, in path order; each is removed only when it is empty. */
  directoryPaths: readonly string[];
}
