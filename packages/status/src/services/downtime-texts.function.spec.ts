import { describe, expect, it } from 'vitest';

import { draftWords } from '../constants/draft-words.constant.js';
import { buildUsualResolvedMessage } from './downtime-texts.function.js';

describe('buildUsualResolvedMessage (F50)', () => {
  it('is the usual sentence of Resolved alone while no component is named', () => {
    expect(buildUsualResolvedMessage([])).toBe('This is resolved.');
  });

  it('names one component as the monitor does', () => {
    expect(buildUsualResolvedMessage(['Payments API'])).toBe(
      'This is resolved. Payments API has worked normally.',
    );
  });

  it('names many components as the monitor does, in the same words', () => {
    const names = ['Payments API', 'Webhooks', 'Dashboard'];

    expect(buildUsualResolvedMessage(names)).toBe(
      'This is resolved. Payments API, Webhooks and Dashboard have worked normally.',
    );
    expect(draftWords.resolved('Payments API, Webhooks and Dashboard', false, '14:05')).toContain(
      'Payments API, Webhooks and Dashboard have worked normally since 14:05.',
    );
  });
});
