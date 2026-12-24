import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type IToolchain, ToolchainKind } from '@stainlex/writer-kit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { pythonBaselineCheckCommands } from '../constants/baseline-test-layouts.constant.js';
import { BaselineCheckUnavailableException } from '../exceptions/baseline-check-unavailable.exception.js';
import { resolveToolInvocation } from './baseline-check-invocation.js';

/**
 * The baseline check's tool lookup, with a toolchain `node_modules` directory (M6 task 596): the action
 * on a CI runner has no `node_modules` beside it, so its workflow names one.
 */
describe('resolveToolInvocation', () => {
  let modulesDirectory = '';

  beforeEach(() => {
    modulesDirectory = join(mkdtempSync(join(tmpdir(), 'stainlex-baseline-tool-')), 'node_modules');
  });

  afterEach(() => {
    rmSync(join(modulesDirectory, '..'), { recursive: true, force: true });
  });

  it('finds a Node package bin in the toolchain modules directory first', () => {
    const bin = join(modulesDirectory, 'typescript', 'bin', 'tsc');
    mkdirSync(join(bin, '..'), { recursive: true });
    writeFileSync(bin, '');
    const toolchain: IToolchain = {
      resolve: () => process.execPath,
      resolveModulesDirectory: () => modulesDirectory,
    };

    const invocation = resolveToolInvocation(toolchain, {
      command: 'typescript/bin/tsc',
      toolchain: ToolchainKind.nodePackage,
      args: ['--noEmit'],
    });

    expect(invocation).toEqual({ executable: process.execPath, args: [bin, '--noEmit'] });
  });

  it('still refuses a package found in neither place', () => {
    const toolchain: IToolchain = {
      resolve: () => process.execPath,
      resolveModulesDirectory: () => modulesDirectory,
    };

    expect(() =>
      resolveToolInvocation(toolchain, {
        command: 'no-such-package/bin/x',
        toolchain: ToolchainKind.nodePackage,
        args: [],
      }),
    ).toThrow(BaselineCheckUnavailableException);
    expect(() =>
      resolveToolInvocation(toolchain, {
        command: 'no-such-package/bin/x',
        toolchain: ToolchainKind.nodePackage,
        args: [],
      }),
    ).toThrow(`no-such-package/bin/x is not installed with stainlex nor in ${modulesDirectory}`);
  });

  it("runs Python's baseline check on the pyright toolchain's Node script, with JSON output", () => {
    const pyrightEntry = join(modulesDirectory, '..', 'pyright', 'index.js');
    const resolvedKinds: ToolchainKind[] = [];
    const toolchain: IToolchain = {
      resolve: (kind) => {
        resolvedKinds.push(kind);
        return kind === ToolchainKind.pyright ? pyrightEntry : process.execPath;
      },
    };

    const invocations = pythonBaselineCheckCommands.map((command) =>
      resolveToolInvocation(toolchain, command),
    );

    expect(pythonBaselineCheckCommands.map(({ toolchain: kind }) => kind)).toEqual([
      ToolchainKind.pyright,
    ]);
    expect(resolvedKinds).toEqual([ToolchainKind.pyright, ToolchainKind.nodePackage]);
    expect(invocations).toEqual([
      { executable: process.execPath, args: [pyrightEntry, '--outputjson'] },
    ]);
  });

  it('uses the environment pyright when PATH has another', () => {
    const environmentPyright = join(modulesDirectory, '..', 'cache', 'pyright', 'index.js');
    const resolvedKinds: ToolchainKind[] = [];
    const toolchain: IToolchain = {
      resolve: (kind) => {
        resolvedKinds.push(kind);
        return kind === ToolchainKind.pyright ? '/usr/bin/pyright' : process.execPath;
      },
    };

    const invocations = pythonBaselineCheckCommands.map((command) =>
      resolveToolInvocation(toolchain, command, {
        pythonInterpreter: '/cache/venv/bin/python',
        pyright: environmentPyright,
      }),
    );

    expect(resolvedKinds).toEqual([ToolchainKind.nodePackage]);
    expect(invocations).toEqual([
      {
        executable: process.execPath,
        args: [environmentPyright, '--outputjson', '--pythonpath', '/cache/venv/bin/python'],
      },
    ]);
  });

  it("runs an executable pyright and a python command on the environment's tools", () => {
    const toolchain: IToolchain = { resolve: () => '/usr/bin/other' };
    const environment = { pythonInterpreter: '/cache/venv/bin/python', pyright: '/cache/pyright' };

    expect(
      resolveToolInvocation(
        toolchain,
        { command: 'pyright', toolchain: ToolchainKind.pyright, args: ['--version'] },
        environment,
      ),
    ).toEqual({
      executable: '/cache/pyright',
      args: ['--version', '--pythonpath', '/cache/venv/bin/python'],
    });
    expect(
      resolveToolInvocation(
        toolchain,
        { command: 'python', toolchain: ToolchainKind.python, args: ['-m', 'mypy'] },
        environment,
      ),
    ).toEqual({ executable: '/cache/venv/bin/python', args: ['-m', 'mypy'] });
  });
});
