import { ToolchainKind } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { toToolEnvironment } from './tool-environment.constant.js';

/** A Go command that adds `-mod=mod` to the inherited `GOFLAGS` and sets `GOWORK`. */
const goCommand = {
  command: 'go',
  toolchain: ToolchainKind.go,
  args: ['build'],
  env: [
    { name: 'GOFLAGS', value: '-mod=mod', isAppended: true },
    { name: 'GOWORK', value: 'off' },
  ],
};

describe('toToolEnvironment (M18 task 1355, fix round 2)', () => {
  it("adds an appended variable to the user's own value, and sets the others over theirs", () => {
    expect(
      toToolEnvironment(goCommand, { GOFLAGS: '-tags=netgo', GOWORK: '/work/go.work' }),
    ).toEqual({
      GOFLAGS: '-tags=netgo -mod=mod',
      GOWORK: 'off',
    });
  });

  it('sets an appended variable alone when the user has none, or an empty one', () => {
    expect(toToolEnvironment(goCommand, {})).toEqual({ GOFLAGS: '-mod=mod', GOWORK: 'off' });
    expect(toToolEnvironment(goCommand, { GOFLAGS: '  ' })).toEqual({
      GOFLAGS: '-mod=mod',
      GOWORK: 'off',
    });
    expect(toToolEnvironment(goCommand)).toEqual({ GOFLAGS: '-mod=mod', GOWORK: 'off' });
  });
});
