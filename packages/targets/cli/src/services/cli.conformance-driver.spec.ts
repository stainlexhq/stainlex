import { ModelNamingService } from '@stainlex/sdk-model';
import { GoSurface } from '@stainlex/target-go/naming';
import { ToolchainKind } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { createGoModule } from '../../../go/src/go.module.js';
import { buildCommandsModel } from '../../test/commands-cli.js';
import { createCliModule } from '../cli.module.js';

const modelNamingService = new ModelNamingService();
const { cliConformanceDriver: driver } = createCliModule(modelNamingService);

describe('CliConformanceDriver (M10 task 817)', () => {
  it('builds go with the same-named variant', () => {
    const goVariants = createGoModule(modelNamingService).goConformanceDriver.buildVariants;

    expect(driver.dependencyTargets).toEqual(['go']);
    expect(driver.buildVariants).toEqual([
      { name: 'v1', targetOptions: {} },
      { name: 'v2', targetOptions: {} },
    ]);
    expect(driver.buildVariants.map(({ name }) => name)).toEqual(
      goVariants.map(({ name }) => name),
    );
  });

  it('runs the driver program it builds, once per scenario', () => {
    expect(driver.target).toBe('cli');
    expect(driver.sdkDirectoryName).toBe('cli');
    expect(driver.runVariants).toEqual(['default']);
    expect(driver.runCommand('/fixture')).toMatchObject({
      toolchain: ToolchainKind.builtBinary,
      args: [],
    });
  });

  it('builds without the path of the fixture, which would fill the build cache (M11)', () => {
    const commands = driver.prepareCommands();

    expect(commands).toHaveLength(2);
    expect(commands.every(({ args }) => args.includes('-trimpath'))).toBe(true);
  });

  it('writes its program and its command map beside the CLI, never into it', async () => {
    const files = driver.files(await buildCommandsModel(GoSurface.v2));

    expect(files.map(({ path }) => path)).toEqual([
      'conformance/cli-command-map.json',
      'cli.go.mod',
      'cli.go.sum',
      'conformance/go.mod',
      'conformance/main.go',
      'conformance/support.go',
      'conformance/command.go',
      'conformance/proxy.go',
    ]);
    expect(files.every(({ content }) => !content.includes('\r'))).toBe(true);
  });
});
