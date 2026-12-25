import { describe, expect, it, vi } from 'vitest';

vi.mock('./stainlex-key-sets.constant.js', () => ({
  stainlexKeySets: [
    {
      feature: 'F99',
      keys: [
        { keyPattern: 'fake_honoured', schema: { type: 'string' }, isHonoured: true },
        { keyPattern: 'fake_planned', schema: { type: 'string' }, isHonoured: false },
      ],
    },
  ],
}));

describe('honouredKeys', () => {
  it('appends the honoured keys of each stainlex key set, and only those', async () => {
    const { honouredKeys } = await import('./honoured-keys.constant.js');

    expect(honouredKeys).toContain('organization.name');
    expect(honouredKeys).toContain('fake_honoured');
    expect(honouredKeys).not.toContain('fake_planned');
  });
});
