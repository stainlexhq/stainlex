import { describe, expect, it } from 'vitest';

import { isOldFileKey, isOwnKey, readEmergencyId, readRecordId } from './publish-key.function.js';

/** An id as Instatus makes them. */
const longId = 'cl9x2m1q8zp0000k3j9xabcde1';

describe('the keys of the public store (F50, task 1907)', () => {
  it('knows the files of an incident and a component with a long id', () => {
    for (const id of ['k3j9x2m1q8zp', longId, 'a'.repeat(40)]) {
      expect(readRecordId(`incidents/${id}`)).toBe(id);
      expect(readRecordId(`api/v2/components/${id}.json`)).toBe(id);
      expect(isOldFileKey(`api/v2/incidents/${id}.json`)).toBe(true);
      expect(isOwnKey(`incidents/${id}`)).toBe(true);
    }
  });

  it('takes nothing else for an id', () => {
    const others = ['k3j9x2m1q8z', 'a'.repeat(41), 'unresolved', 'K3J9X2M1Q8ZP', `${longId}/x`];
    for (const id of [...others, '../k3j9x2m1q8zp', 'k3j9x2m1-8zp', 'k3j9x2m1q8zp\n']) {
      expect(readRecordId(`incidents/${id}`), id).toBeNull();
      expect(readRecordId(`api/v2/incidents/${id}.json`), id).toBeNull();
      expect(isOldFileKey(`incidents/${id}`), id).toBe(false);
      expect(isOwnKey(`incidents/${id}`), id).toBe(false);
    }
  });

  it('knows a change made without the admin by an id of ours only', () => {
    expect(readEmergencyId('emergency/k3j9x2m1q8zp.json')).toBe('k3j9x2m1q8zp');
    expect(readEmergencyId(`emergency/${longId}.json`)).toBeNull();
    expect(readEmergencyId('emergency/a/k3j9x2m1q8zp.json')).toBeNull();
  });
});
