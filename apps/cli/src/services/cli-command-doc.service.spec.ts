import { describe, expect, it } from 'vitest';

import {
  CapturingReporter,
  createCliProgramServiceOverUncalledCore,
} from './cli-program.spec-support.js';

const program = createCliProgramServiceOverUncalledCore(new CapturingReporter());
const commands = await program.describeCommands();

describe('CliProgramService.describeCommands', () => {
  it('lists commands by full path, parents before their subcommands, in registration order', () => {
    const paths = commands.map((command) => command.path);

    expect(paths.slice(0, 2)).toEqual(['build', 'lint']);
    expect(paths.indexOf('monitor')).toBeLessThan(paths.indexOf('monitor import'));
    expect(paths.indexOf('monitor import')).toBeLessThan(paths.indexOf('monitor import runscope'));
    expect(commands.find((command) => command.path === 'monitor')?.subcommands).toContain(
      'monitor import',
    );
  });

  it('leaves out the later-phase stubs', () => {
    const paths = commands.map((command) => command.path);

    expect(paths).not.toContain('studio');
    expect(paths).not.toContain('lsp');
  });

  it('leaves out hidden options such as the monitor init --ci alias', () => {
    const monitorInit = commands.find((command) => command.path === 'monitor init');

    expect(monitorInit?.options.map((option) => option.long)).not.toContain('--ci');
  });

  it('records arguments, mandatory options and value names', () => {
    const importRunscope = commands.find((command) => command.path === 'monitor import runscope');
    const spec = commands.find((command) => command.path === 'spec');

    expect(importRunscope?.arguments).toEqual([
      expect.objectContaining({ name: 'files', required: false, variadic: true }),
    ]);
    expect(importRunscope?.options.find((option) => option.long === '--bucket')).toMatchObject({
      valueName: 'key',
      mandatory: false,
    });
    expect(spec?.options).toEqual([
      expect.objectContaining({ long: '--transformed', mandatory: true }),
    ]);
  });

  it('records the global flags with their choices and defaults, and marks commander built-ins', async () => {
    const globalOptions = await program.describeGlobalOptions();
    const format = globalOptions.find((option) => option.long === '--format');

    expect(format).toMatchObject({
      defaultValue: 'pretty',
      choices: ['pretty', 'json', 'jsonl', 'junit'],
      builtIn: false,
    });
    expect(globalOptions.filter((option) => option.builtIn).map((option) => option.flags)).toEqual([
      '-V, --version',
      '-h, --help',
    ]);
  });
});
