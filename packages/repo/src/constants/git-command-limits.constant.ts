/**
 * How long one git command may run before it is killed and reported as failed: two minutes.
 *
 * @remarks
 * A bound far above what a local read needs, even checking out a large SDK's tree, whose only job
 * is to turn a hung git (a lock held by another process, a credential prompt) into a failure
 * instead of a run that never ends.
 */
export const gitCommandTimeoutMs = 120_000;

/**
 * The most characters kept of a git command's output. A revision is forty or sixty-four
 * characters, and a failure's message is a few lines, so this keeps enough to read either. A
 * command that lists many lines is read under {@link gitListLimitChars} instead.
 */
export const gitOutputLimitChars = 20_000;

/**
 * The most characters kept of one file read whole at a revision (`cat-file blob`): eight million,
 * far above any changelog or release file an SDK repository holds, yet bounded, so a stray binary
 * blob raises `GitFileTooLongException` instead of filling memory.
 */
export const gitFileLimitChars = 8_000_000;

/**
 * The most characters kept of a git command that lists a repository's refs, commits, paths or
 * trailers and must see all of it: eight million, as {@link gitFileLimitChars} is for a file. A
 * cut list would be silently incomplete, so a list above this limit raises
 * `GitCommandFailedException` ("its output was too long") instead.
 */
export const gitListLimitChars = 8_000_000;

/**
 * How many times a fast-forward push is tried before it raises `Repo/PushRejected` (M6 plan,
 * task 555): the first push, then two more after a fetch and the caller's redo.
 */
export const pushAttemptLimit = 3;

/**
 * How many merges' brought-in commit lists are read at once (one git process each), so a history
 * with many merges never starts them all together.
 */
export const mergeReadBatchSize = 16;
