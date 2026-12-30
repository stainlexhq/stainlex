import { describe, expect, it } from 'vitest';

import { draftWords } from '../constants/draft-words.constant.js';
import { buildUsualResolvedMessage } from './downtime-texts.function.js';

describe('buildUsualResolvedMessage (F50)', () => {
  it('is the usual sentence of Resolved alone while no component is named', () => {
    expect(buildUsualResolvedMessage([])).toBe('This is resolved.');
  });

  it('names one component as the monitor does', () => {
    expect(buildUsualResolvedMessage(['Payments API'])).toBe(
      'This is resolved. The problem with Payments API is over.',
    );
  });

  it('names many components as the monitor does, in the same words', () => {
    const names = ['Payments API', 'Webhooks', 'Dashboard'];

    expect(buildUsualResolvedMessage(names)).toBe(
      'This is resolved. The problem with Payments API, Webhooks and Dashboard is over.',
    );
    expect(draftWords.resolved('Payments API, Webhooks and Dashboard', '14:05')).toContain(
      'There has been no problem with Payments API, Webhooks and Dashboard since 14:05.',
    );
  });
});
