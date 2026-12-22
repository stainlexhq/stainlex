import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';

/**
 * The groups the CLI reference sorts every registered command into, in reading order, each with its
 * commands in listing order (a command's place in its group is its `order` in the page's
 * front-matter).
 *
 * @remarks
 * A command with no group, or a group naming a command that is not registered, fails
 * `cli-reference.spec.ts` and the generator. A parent (`release`, `workspace`, `monitor`,
 * `monitor import`, `postman`) is listed in its subcommands' group, ahead of them.
 */
export const cliCommandGroups: readonly ICliCommandGroup[] = [
  { name: 'Get started', order: 1, commands: ['init', 'lint', 'schema', 'spec'] },
  {
    name: 'Build and release',
    order: 2,
    commands: ['build', 'preview', 'diff', 'release', 'release status'],
  },
  {
    name: 'Migrate',
    order: 3,
    commands: ['migrate', 'adopt', 'workspace', 'workspace init', 'workspace status'],
  },
  { name: 'Test', order: 4, commands: ['conformance'] },
  {
    name: 'Monitor',
    order: 5,
    commands: [
      'monitor',
      'monitor setup',
      'monitor import',
      'monitor import runscope',
      'monitor generate',
      'monitor run',
      'monitor daemon',
      'monitor serve',
      'monitor init',
      'monitor bundle',
      'monitor explain',
      'monitor schema',
      'monitor dashboard',
    ],
  },
  {
    name: 'Postman',
    order: 6,
    commands: ['postman', 'postman setup', 'postman generate', 'postman push'],
  },
];
