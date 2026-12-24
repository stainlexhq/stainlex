import { describe, expect, it } from 'vitest';

import { RefusingMailTransport } from './refusing.mail-transport.js';

describe('RefusingMailTransport', () => {
  it('does not deliver and names the runner', async () => {
    const outcome = await new RefusingMailTransport().send();
    expect(outcome).toEqual({
      isDelivered: false,
      replyCode: null,
      isPermanent: true,
      reason: 'email is not supported on this runner',
    });
  });
});
