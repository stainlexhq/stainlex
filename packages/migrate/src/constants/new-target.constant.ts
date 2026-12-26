/** The CLI target, which is written over the Go SDK. */
export const cliTargetName = 'cli';

/** The target `cli` is built on. */
export const goTargetName = 'go';

/**
 * The targets stainlex 0.3 ignored with a Warning, so a project may enable one with no output path (R92),
 * in the order the workspace file gets them. `cli` is built since 0.4; `docs` and `openapi` are previews.
 */
export const newTargetNames: readonly string[] = [cliTargetName, 'docs', 'openapi'];
