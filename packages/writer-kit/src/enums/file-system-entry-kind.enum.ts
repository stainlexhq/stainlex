/** What a path itself is, a link not being followed. */
export enum FileSystemEntryKind {
  /** A file, or any other entry that is neither a directory nor a link. */
  file = 'file',
  /** A directory. */
  directory = 'directory',
  /** A symbolic link or a Windows junction, whether or not its target exists. */
  link = 'link',
}
