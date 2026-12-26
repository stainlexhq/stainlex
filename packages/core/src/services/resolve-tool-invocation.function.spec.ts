import { type IToolchain, ToolchainKind } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { resolveToolInvocation } from './resolve-tool-invocation.function.js';

/** A toolchain whose pnpm is the given program. */
const createToolchain = (pnpm: string): IToolchain => ({
  resolve: (kind) => (kind === ToolchainKind.pnpm ? pnpm : '/node'),
});

describe('resolveToolInvocation', () => {
  it('runs a Node script, as pnpm is on Windows, on Node (M9 task 762)', () => {
    expect(
      resolveToolInvocation(createToolchain('/pnpm.mjs'), ToolchainKind.pnpm, ['install']),
    ).toEqual({ command: '/node', args: ['/pnpm.mjs', 'install'] });
  });

  it('runs any other program itself', () => {
    expect(
      resolveToolInvocation(createToolchain('/bin/pnpm'), ToolchainKind.pnpm, ['install']),
    ).toEqual({ command: '/bin/pnpm', args: ['install'] });
  });
});
