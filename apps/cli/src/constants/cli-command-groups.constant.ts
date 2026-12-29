import { CommandEffect } from '../enums/command-effect.enum.js';
import type { ICliCommandEntry } from '../interfaces/i-cli-command-entry.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { ICliOptionEffect } from '../interfaces/i-cli-option-effect.js';
import { statusCommandGroup } from './status-command-group.constant.js';

/**
 * One option's classification; most options only add `read` on top of their command.
 */
function classify(
  long: string,
  effect: CommandEffect = CommandEffect.read,
  omittedEffect: CommandEffect | null = null,
): ICliOptionEffect {
  return { long, effect, omittedEffect };
}

/**
 * The classifications of options that each only add `read`.
 */
function readOptions(...longs: readonly string[]): ICliOptionEffect[] {
  return longs.map((long) => classify(long));
}

/**
 * A command that only groups subcommands: it runs nothing, so it has no effect and no options.
 */
function group(path: string): ICliCommandEntry {
  return { path, effect: null, optionEffects: [] };
}

/** Why a command that only ends when it is interrupted is no tool. */
const runsUntilStopped = 'it runs until it is stopped';

/** `--offline`: passing it is `read`; leaving it out lets a cold cache install toolchains, which is `remote`. */
const offline = classify('--offline', CommandEffect.read, CommandEffect.remote);

/**
 * The groups the CLI reference sorts every registered command into, in reading order, each with its
 * commands in listing order (a command's place in its group is its `order` in the page's
 * front-matter), and the safety class of every command and every option (M11 design v2 §4, appendix §A).
 *
 * @remarks
 * - A command with no group, or a group naming a command that is not registered, fails
 *   `cli-reference.spec.ts` and the generator. A parent (`release`, `workspace`, `monitor`,
 *   `monitor import`, `postman`, `status`) is listed in its subcommands' group, ahead of them, with a null effect.
 * - **Fails closed (D211).** Every option of every command is listed; an option missing here fails
 *   `cli-reference.spec.ts` and is never served by `stainlex mcp`. Any network I/O is `remote` (D212). The resolved
 *   list is pinned in `command-effects.golden.json`, so a change to a classification is a reviewed diff.
 * - Raised above appendix §A by the task 842 audit, never lowered: `adopt --resume` (it continues a pushed adoption).
 * - **An agent changes a file only when git can restore it:** `init` and `migrate --write` refuse any other, and
 *   `--allow-dirty`, which lifts that guard, is unservable.
 * - **Nothing served runs a check file or a script** (ruling R47): `monitor run`, `daemon` and `serve` resolve
 *   `{{env.NAME}}` and run scripts from files an agent may have written, then call the address the file names.
 * - **Nothing served pushes to a git remote** (ruling R31): `build --push` and `--integrate`, `adopt --push`, and
 *   `adopt --rollback`, which pushes a revert, are unservable.
 * - **An agent never names an environment variable or the address its value goes to** (M11 lane D review, I-2):
 *   `--token-env`, `--api-key-env` and `--api-url` are unservable, so a call uses the vendor's own variable and
 *   address. Together they would send any secret of the user's anywhere. `conformance --runtime` is unservable too,
 *   because the program it runs gets the whole environment.
 * - The group names, in kebab case, are the `stainlex mcp --toolsets` slugs.
 */
export const cliCommandGroups: readonly ICliCommandGroup[] = [
  {
    name: 'Get started',
    order: 1,
    commands: [
      {
        path: 'init',
        effect: CommandEffect.write,
        optionEffects: [
          ...readOptions('--org', '--target', '--from', '--api'),
          classify('--allow-dirty', CommandEffect.unservable),
        ],
      },
      {
        path: 'lint',
        effect: CommandEffect.read,
        optionEffects: [
          classify('--watch', CommandEffect.unservable),
          classify('--fix', CommandEffect.write),
        ],
      },
      { path: 'schema', effect: CommandEffect.read, optionEffects: [classify('--result')] },
      { path: 'spec', effect: CommandEffect.read, optionEffects: [classify('--transformed')] },
      { path: 'explain', effect: CommandEffect.read, optionEffects: [] },
    ],
  },
  {
    name: 'Build and release',
    order: 2,
    commands: [
      {
        path: 'build',
        effect: CommandEffect.write,
        optionEffects: [
          classify('--target'),
          classify('--skip-tests'),
          classify('--skip-unsupported'),
          offline,
          classify('--integrate', CommandEffect.unservable),
          classify('--push', CommandEffect.unservable),
          classify('--resume', CommandEffect.unservable),
          classify('--config-branch', CommandEffect.unservable),
        ],
      },
      {
        path: 'preview',
        effect: CommandEffect.remote,
        optionEffects: [
          classify('--base'),
          classify('--watch', CommandEffect.unservable),
          classify('--skip-unsupported'),
        ],
      },
      {
        path: 'diff',
        effect: CommandEffect.read,
        optionEffects: [classify('--breaking'), classify('--sdk-repo'), offline],
      },
      group('release'),
      { path: 'release status', effect: CommandEffect.read, optionEffects: [] },
      {
        path: 'docs',
        effect: CommandEffect.unservable,
        unservedReason: runsUntilStopped,
        optionEffects: [],
      },
    ],
  },
  {
    name: 'Migrate',
    order: 3,
    commands: [
      {
        path: 'migrate',
        effect: CommandEffect.read,
        optionEffects: [
          classify('--out', CommandEffect.write),
          classify('--write', CommandEffect.write),
          ...readOptions('--from', '--api', '--org', '--target'),
          classify('--allow-dirty', CommandEffect.unservable),
          classify('--check-export'),
          classify('--repo'),
          classify('--config-repo'),
          classify('--transformed-spec'),
          classify('--build-record'),
        ],
      },
      {
        path: 'adopt',
        effect: CommandEffect.remote,
        optionEffects: [
          classify('--frozen-at'),
          classify('--config-repo'),
          classify('--transformed-spec'),
          classify('--bot-identity'),
          classify('--push', CommandEffect.unservable),
          classify('--resume', CommandEffect.remote),
          classify('--rollback', CommandEffect.unservable),
        ],
      },
      group('workspace'),
      {
        path: 'workspace init',
        effect: CommandEffect.write,
        optionEffects: [classify('--output-path')],
      },
      { path: 'workspace status', effect: CommandEffect.read, optionEffects: [] },
    ],
  },
  {
    name: 'Test',
    order: 4,
    commands: [
      {
        path: 'conformance',
        effect: CommandEffect.write,
        optionEffects: [
          classify('--target'),
          classify('--scenario'),
          classify('--runtime', CommandEffect.unservable),
          classify('--isolated'),
          classify('--build-variant'),
          offline,
        ],
      },
    ],
  },
  {
    name: 'Monitor',
    order: 5,
    commands: [
      group('monitor'),
      {
        path: 'monitor setup',
        effect: CommandEffect.remote,
        optionEffects: [classify('--platform')],
      },
      group('monitor import'),
      {
        path: 'monitor import runscope',
        effect: CommandEffect.write,
        optionEffects: [
          classify('--bucket', CommandEffect.remote),
          classify('--token-env', CommandEffect.unservable),
          classify('--api-url', CommandEffect.unservable),
          classify('--out'),
          classify('--dry-run'),
        ],
      },
      {
        path: 'monitor generate',
        effect: CommandEffect.write,
        optionEffects: [classify('--out'), classify('--dry-run')],
      },
      {
        path: 'monitor run',
        effect: CommandEffect.unservable,
        unservedReason:
          'a check file can send any environment variable to any address. Run it in a terminal or in CI',
        optionEffects: readOptions(
          '--dir',
          '--state',
          '--due',
          '--environment',
          '--label',
          '--location',
          '--history',
          '--dashboard',
          '--no-excerpts',
          '--concurrency',
          '--runner-interval',
          '--no-notify',
          '--report-file',
          '--no-report-file',
        ),
      },
      {
        path: 'monitor daemon',
        effect: CommandEffect.unservable,
        unservedReason: runsUntilStopped,
        optionEffects: readOptions(
          '--dir',
          '--state',
          '--environment',
          '--label',
          '--location',
          '--history',
          '--dashboard',
          '--no-excerpts',
          '--concurrency',
        ),
      },
      {
        path: 'monitor serve',
        effect: CommandEffect.unservable,
        unservedReason: runsUntilStopped,
        optionEffects: readOptions(
          '--dir',
          '--state',
          '--report-prefix',
          '--port',
          '--label',
          '--location',
          '--history',
          '--dashboard',
          '--no-excerpts',
          '--concurrency',
        ),
      },
      {
        path: 'monitor init',
        effect: CommandEffect.write,
        optionEffects: [classify('--target'), classify('--dir'), classify('--output')],
      },
      {
        path: 'monitor bundle',
        effect: CommandEffect.write,
        optionEffects: [classify('--target'), classify('--dir'), classify('--out')],
      },
      { path: 'monitor explain', effect: CommandEffect.read, optionEffects: [] },
      {
        path: 'monitor schema',
        effect: CommandEffect.read,
        optionEffects: [classify('--report'), classify('--settings')],
      },
      {
        path: 'monitor dashboard',
        effect: CommandEffect.write,
        optionEffects: [
          classify('--history', CommandEffect.remote),
          classify('--out', CommandEffect.remote),
          classify('--no-excerpts'),
        ],
      },
    ],
  },
  {
    name: 'Postman',
    order: 6,
    commands: [
      group('postman'),
      { path: 'postman setup', effect: CommandEffect.remote, optionEffects: [] },
      {
        path: 'postman generate',
        effect: CommandEffect.write,
        optionEffects: [classify('--out'), classify('--dry-run')],
      },
      {
        path: 'postman push',
        effect: CommandEffect.remote,
        optionEffects: [
          ...readOptions('--out', '--collection'),
          classify('--api-key-env', CommandEffect.unservable),
          classify('--api-url', CommandEffect.unservable),
          ...readOptions('--prune', '--dry-run', '--create', '--workspace'),
        ],
      },
    ],
  },
  statusCommandGroup,
  {
    name: 'Agents',
    order: 8,
    commands: [
      {
        path: 'mcp',
        effect: CommandEffect.unservable,
        unservedReason: runsUntilStopped,
        optionEffects: readOptions('--cwd', '--allow', '--toolsets'),
      },
    ],
  },
];
