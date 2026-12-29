import type * as statusServerPackage from '@stainlex/status-server';
import { describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from './core.module.js';

const serverLoads = vi.hoisted(() => ({ count: 0 }));

vi.mock('@stainlex/status-server', async (importOriginal) => {
  serverLoads.count += 1;
  return importOriginal<typeof statusServerPackage>();
});

describe('createStatusMethods (F50, task 1720)', () => {
  it('loads the server package only when a command asks for the admin', async () => {
    const { status } = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });

    expect(status.statusModule).toHaveProperty('createStore');
    expect(serverLoads.count).toBe(0);

    await expect(status.loadServerModule()).resolves.toHaveProperty('createAdminHandler');
    expect(serverLoads.count).toBe(1);
  });
});
