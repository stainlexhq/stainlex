import { CommandEffect } from '../enums/command-effect.enum.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { ICliOptionEffect } from '../interfaces/i-cli-option-effect.js';

/** Why no `status` command is a tool yet: the toolset arrives with a later release (F50, design part 3 §12). */
const notServedYet = 'the status commands have no toolset yet';

/** @returns the classes of options that each only add `read` to a command that is not served anyway. */
function readOptions(...longs: readonly string[]): ICliOptionEffect[] {
  return longs.map((long) => ({ long, effect: CommandEffect.read, omittedEffect: null }));
}

/**
 * The `stainlex status` commands (F50, design appendix §C), one group of `cliCommandGroups`. In a file of its own so that
 * the table of groups stays under the file-size cap.
 */
export const statusCommandGroup: ICliCommandGroup = {
  name: 'Status',
  order: 7,
  commands: [
    { path: 'status', effect: null, optionEffects: [] },
    {
      path: 'status init',
      effect: CommandEffect.unservable,
      unservedReason: 'it asks for the key of your store. Run it in a terminal',
      optionEffects: ['--store', '--page', '--admin'].map((long) => ({
        long,
        effect: CommandEffect.read,
        omittedEffect: null,
      })),
    },
    {
      path: 'status schema',
      effect: CommandEffect.unservable,
      unservedReason: notServedYet,
      optionEffects: [],
    },
    {
      path: 'status serve',
      effect: CommandEffect.unservable,
      unservedReason: 'it runs until it is stopped',
      optionEffects: readOptions('--admin-port', '--state'),
    },
    {
      path: 'status doctor',
      effect: CommandEffect.unservable,
      unservedReason: notServedYet,
      optionEffects: readOptions('--state'),
    },
    {
      path: 'status publish',
      effect: CommandEffect.unservable,
      unservedReason: notServedYet,
      optionEffects: readOptions('--to', '--dry-run', '--plain', '--state'),
    },
    {
      path: 'status preview',
      effect: CommandEffect.unservable,
      unservedReason: notServedYet,
      optionEffects: readOptions('--out', '--state'),
    },
    {
      path: 'status backup',
      effect: CommandEffect.unservable,
      unservedReason: notServedYet,
      optionEffects: readOptions('--state'),
    },
    {
      path: 'status restore',
      effect: CommandEffect.unservable,
      unservedReason: 'it replaces the database of your status page. Run it on the host',
      optionEffects: readOptions('--state'),
    },
    {
      path: 'status export',
      effect: CommandEffect.unservable,
      unservedReason: 'it prints the names and email addresses of your team. Run it on the host',
      optionEffects: readOptions('--state'),
    },
    {
      path: 'status sign-in-link',
      effect: CommandEffect.unservable,
      unservedReason:
        'whoever has the link it prints can sign in to the status page. Run it on the host',
      optionEffects: readOptions('--email', '--role', '--state'),
    },
  ],
};
