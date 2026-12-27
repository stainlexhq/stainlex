import type { ILaterPhaseCommand } from '../interfaces/i-later-phase-command.js';

/**
 * Every command in F42's table that is not built yet (all but `adopt`, `build`, `conformance`,
 * `diff`, `init`, `lint`, `migrate`, `preview`, `release`, `schema`, `spec` and `workspace`), with the feature that owns it and that feature's phase (each `wiki/02-spec/f*.md`
 * page's `phase:` frontmatter).
 *
 * @remarks
 * Declared so each one answers "lands in phase N" with exit `2`, instead of the generic unknown
 * command error that would suggest the command does not exist at all.
 */
export const laterPhaseCommands: readonly ILaterPhaseCommand[] = [
  { name: 'studio', feature: 'F43', phase: 4 },
  { name: 'lsp', feature: 'F44', phase: 4 },
];
