import type { ISdkModel } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { GoRegistryPublisher } from './go.registry-publisher.js';

const { model: acmeModel } = await loadAcmeFixture();
const goRegistryPublisher = new GoRegistryPublisher();
const goModel: ISdkModel = {
  ...acmeModel,
  targetPackages: [
    {
      target: 'go',
      packageName: 'acme',
      directory: '.',
      releaseAssetPattern: null,
      registries: [],
    },
  ],
};

describe('GoRegistryPublisher (F39, task 581)', () => {
  it('names its registry go', () => {
    expect(goRegistryPublisher.registry).toBe('go');
  });

  it('writes no workflow and no script: the release tag is the publication', () => {
    expect(goRegistryPublisher.listFiles(goModel)).toEqual([]);
    expect(goRegistryPublisher.listFiles(acmeModel)).toEqual([]);
  });

  it('adds no release doctor check: Go publishes with no secret', () => {
    expect(goRegistryPublisher.listDoctorChecks(goModel)).toEqual([]);
  });
});
