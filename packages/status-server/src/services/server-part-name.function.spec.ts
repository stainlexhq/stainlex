import { StatusConfigPart, statusConfigPartRules } from '@stainlex/status';
import { describe, expect, it } from 'vitest';

import { serverJobLabels } from '../constants/team-alert-words.constant.js';
import { ServerJob } from '../enums/server-job.enum.js';
import { describeServerPart } from './server-part-name.function.js';

describe('describeServerPart (F50)', () => {
  it('has plain words for every part that can fail', () => {
    const namedParts = [
      ...statusConfigPartRules.map(({ part }) => part),
      ...Object.keys(serverJobLabels),
    ];
    const allParts = [...Object.values(StatusConfigPart), ...Object.values(ServerJob)];

    expect(namedParts.sort()).toEqual(allParts.sort());
  });

  it('keeps what is said about a part', () => {
    expect(describeServerPart('monitorHistory: the check a: b')).toBe(
      'reading the monitor: the check a: b',
    );
  });
});
