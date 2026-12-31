import { CommandEffect } from '../enums/command-effect.enum.js';
import type { ICliCommandEntry } from '../interfaces/i-cli-command-entry.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { ICliOptionEffect } from '../interfaces/i-cli-option-effect.js';

/** Why no `status` command is a tool yet: the toolset arrives with a later release (F50, design part 3 §12). */
const notServedYet = 'the status commands have no toolset yet';

/** @returns the classes of options that each only add `read` to a command that is not served anyway. */
function readOptions(...longs: readonly string[]): ICliOptionEffect[] {
  return longs.map((long) => ({ long, effect: CommandEffect.read, omittedEffect: null }));
}

/** Why writing without the admin is never a tool: it goes past everything that says who may do what (part 3 §12). */
const notWithoutAdmin =
  'with --without-admin it writes with the key of the store. Run it in a terminal';

/** The flags of every command that changes the page. */
const writeFlags = ['--admin', '--without-admin', '--store', '--dry-run', '--drill', '--tell'];

/** @returns the entry of a command that only groups others. */
function describeGroup(path: string): ICliCommandEntry {
  return { path, effect: null, optionEffects: [] };
}

/** @returns the entry of a command that changes the page, with its flags besides those all of them have. */
function describeWrite(path: string, ...longs: readonly string[]): ICliCommandEntry {
  return {
    ...{ path, effect: CommandEffect.unservable, unservedReason: notWithoutAdmin },
    optionEffects: readOptions(...longs, ...writeFlags),
  };
}

/** @returns the entry of a command that works only through the admin, with its flags besides `--admin`. */
function describeAdminCall(path: string, ...longs: readonly string[]): ICliCommandEntry {
  return {
    ...{ path, effect: CommandEffect.unservable, unservedReason: notServedYet },
    optionEffects: readOptions(...longs, '--admin'),
  };
}

/** The everyday commands. */
const everydayCommands: readonly ICliCommandEntry[] = [
  describeGroup('status incident'),
  describeWrite(
    ...(['status incident open', '--component', '--message', '--state'] as const),
    ...['--started-at', '--backfill'],
  ),
  describeWrite('status incident update', '--component', '--message', '--state'),
  describeWrite('status incident resolve', '--message'),
  describeAdminCall('status incident list'),
  describeAdminCall('status incident show'),
  describeGroup('status draft'),
  describeAdminCall('status draft list'),
  describeAdminCall(
    ...(['status draft publish', '--component', '--message', '--state'] as const),
    ...['--dry-run', '--tell'],
  ),
  describeAdminCall('status draft dismiss', '--dry-run'),
  describeGroup('status downtime'),
  describeWrite('status downtime add', '--start', '--for', '--component', '--message'),
  describeWrite('status downtime change', '--start', '--for', '--extend', '--message'),
  describeWrite('status downtime start', '--message'),
  describeWrite('status downtime finish', '--message'),
  describeWrite('status downtime cancel', '--message'),
  describeGroup('status component'),
  {
    path: 'status component list',
    effect: CommandEffect.unservable,
    unservedReason: notServedYet,
    optionEffects: readOptions('--admin', '--without-admin', '--store'),
  },
  describeWrite('status component set'),
  describeGroup('status hub'),
  describeAdminCall('status hub list'),
  describeAdminCall('status hub add', '--name', '--group', '--link-only', '--dry-run'),
  describeAdminCall('status hub remove'),
];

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
      optionEffects: readOptions('--admin-port', '--subscriber-port', '--state'),
    },
    ...everydayCommands,
    {
      path: 'status doctor',
      effect: CommandEffect.unservable,
      unservedReason: notServedYet,
      optionEffects: readOptions('--admin-port', '--state'),
    },
    {
      path: 'status publish',
      effect: CommandEffect.unservable,
      unservedReason: notServedYet,
      optionEffects: readOptions(
        ...[
          '--to',
          '--allow-older',
          '--dry-run',
          '--plain',
          '--state',
          '--without-admin',
          '--store',
          '--drill',
        ],
      ),
    },
    {
      path: 'status preview',
      effect: CommandEffect.unservable,
      unservedReason: notServedYet,
      optionEffects: readOptions('--out', '--state', '--admin'),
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
    describeGroup('status import'),
    {
      path: 'status import statuspage',
      effect: CommandEffect.unservable,
      unservedReason:
        'it needs a key that opens a whole Statuspage account, and brings its people over. Run it on the host',
      optionEffects: readOptions('--page', '--dry-run', '--old-subscribers', '--state'),
    },
    {
      path: 'status import instatus',
      effect: CommandEffect.unservable,
      unservedReason:
        'it needs a key that opens your Instatus page, and brings its people over. Run it on the host',
      optionEffects: readOptions('--page', '--dry-run', '--old-subscribers', '--state'),
    },
    describeGroup('status subscribers'),
    {
      path: 'status subscribers export',
      effect: CommandEffect.unservable,
      unservedReason: 'it prints the addresses of your subscribers. Run it on the host',
      optionEffects: readOptions('--state'),
    },
    {
      path: 'status subscribers import',
      effect: CommandEffect.unservable,
      unservedReason:
        'it brings people into the list of your subscribers, and somebody must know that they agreed. Run it on the host',
      optionEffects: readOptions(
        ...['--dry-run', '--owner', '--consent', '--confirmed-at', '--state'],
      ),
    },
    {
      path: 'status subscribers delete',
      effect: CommandEffect.unservable,
      unservedReason: 'it deletes a person for good. Run it on the host',
      optionEffects: readOptions('--dry-run', '--state'),
    },
    {
      path: 'status export',
      effect: CommandEffect.unservable,
      unservedReason:
        'it prints the names and email addresses of your team and of your subscribers. Run it on the host',
      optionEffects: readOptions('--state', '--without-subscribers'),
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
