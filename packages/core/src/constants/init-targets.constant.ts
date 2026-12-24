import { typescriptTarget } from '@stainlex/config';

/**
 * The targets `init` enables when `--target` names none (F9), by name.
 *
 * @remarks
 * TypeScript only. `init --target <name>` (repeatable) adds Python or Go: a guessed config for a real
 * spec can still hit shapes those writers refuse (the Petstore measured 12 Errors for Python and 15
 * for Go on 2026-12-06, each owned by F22 and F23), so they are chosen, not defaulted (H-23).
 * Stainlex's own choice, UNCONFIRMED against Stainless.
 */
export const initTargets: readonly string[] = [typescriptTarget];
