import { CommandEffect } from '../enums/command-effect.enum.js';
import type { ICliOptionEffect } from '../interfaces/i-cli-option-effect.js';

/**
 * The safety class of every global flag but commander's own `--version` and `--help` (M11 design v2 §3, §4).
 *
 * @remarks
 * - `--allow-remote-refs` fetches remote `$ref` documents, so it is `remote` (D212).
 * - `--format` and `--debug` are never served: `stainlex mcp` appends `--format=json` itself, and a stack trace is not
 *   a result.
 * - A global flag missing here fails `cli-reference.spec.ts`, as a command option does (D211).
 */
export const globalOptionEffects: readonly ICliOptionEffect[] = [
  { long: '--spec', effect: CommandEffect.read, omittedEffect: null },
  { long: '--allow-remote-refs', effect: CommandEffect.remote, omittedEffect: null },
  { long: '--config', effect: CommandEffect.read, omittedEffect: null },
  { long: '--format', effect: CommandEffect.unservable, omittedEffect: null },
  { long: '--fail-on', effect: CommandEffect.read, omittedEffect: null },
  { long: '--verbose', effect: CommandEffect.read, omittedEffect: null },
  { long: '--debug', effect: CommandEffect.unservable, omittedEffect: null },
];
