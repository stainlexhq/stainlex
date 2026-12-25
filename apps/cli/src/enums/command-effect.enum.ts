/**
 * What running a `stainlex` command, or passing one of its options, can do to the machine and the world: the safety
 * class `stainlex mcp` serves tools by (M11 design v2 §4, D211, D212).
 *
 * @remarks
 * - The members are declared from the least to the most reach, and that order is the ranking: `--allow <level>`
 *   lists a command or an option only when its effect ranks at or below the level.
 * - **Any network I/O is `remote`**, pinned and hash-checked toolchain downloads included (D212). `read` and `write`
 *   never reach the network.
 * - Classification fails closed: an option with no effect is unservable, and a command with no effect is absent.
 */
export enum CommandEffect {
  /** Changes nothing but caches and temporary directories, and does no network I/O. */
  read = 'read',
  /** Writes files on this machine, with no network I/O. */
  write = 'write',
  /** Any network I/O: toolchain downloads, git fetches and pushes, uploads, notifications and remote stores. */
  remote = 'remote',
  /** Never served at any level: it runs until interrupted, or it touches the integrated branch (P5). */
  unservable = 'unservable',
}
