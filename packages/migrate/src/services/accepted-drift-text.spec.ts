import { describe, expect, it } from 'vitest';

import { acceptedDriftGuideUrl } from '../constants/accepted-drift.constant.js';
import { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';
import type { IAcceptedSurfaceChange } from '../interfaces/i-accepted-surface-change.js';
import { groupAcceptedChanges, renderAcceptedGroups } from './accepted-drift-text.js';

/** One accepted difference of each kind, the kinds in the reverse of the order they are listed in. */
const oneOfEachKind: readonly IAcceptedSurfaceChange[] = Object.values(AcceptedDriftKind)
  .reverse()
  .map((kind) => ({ kind, path: kind, description: `${kind} changed to Promise<T>` }));

describe('the accepted differences as text', () => {
  it('lists every kind, the four that can break code first', () => {
    const groups = groupAcceptedChanges(oneOfEachKind);

    expect(groups.map(({ kind }) => kind)).toEqual(Object.values(AcceptedDriftKind));
    expect(groups.map(({ canBreakCode }) => canBreakCode)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
    for (const { canBreakCode, meaning } of groups) {
      expect(meaning).toMatch(canBreakCode ? /^Can break code that / : /^Breaks no /);
    }
  });

  it('writes each difference in a code span, under its kind with the count and the guide', () => {
    const text = renderAcceptedGroups(groupAcceptedChanges(oneOfEachKind), null);

    expect(text).toContain(acceptedDriftGuideUrl);
    for (const { description } of oneOfEachKind) {
      expect(text).toContain(`(1)\n\n- \`${description}\``);
    }
  });

  it('counts what does not fit, and still names every kind', () => {
    const many = Array.from({ length: 50 }, (_, index): IAcceptedSurfaceChange => ({
      kind: AcceptedDriftKind.streamOptions,
      path: `a${String(index)}`,
      description: 'x'.repeat(100),
    }));
    const groups = groupAcceptedChanges([
      ...many,
      { kind: AcceptedDriftKind.addition, path: 'b', description: 'b was added' },
    ]);

    const text = renderAcceptedGroups(groups, 1_000);

    expect(text.match(/^- `x/gmu)).toHaveLength(9);
    expect(text).toContain('- and 41 more, which the report of `stainlex adopt` lists');
    expect(text).toContain('(50)');
    expect(text).toContain('- and 1 more');
    expect(text).not.toContain('b was added');
  });
});
