import { ModelWireUse } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import {
  buildSurfacePositionsFile,
  surfacePositionsFilePath,
} from './surface-positions-file.constant.js';

describe('buildSurfacePositionsFile', () => {
  it('writes one sorted JSON object, a path recorded with two positions as both', () => {
    const file = buildSurfacePositionsFile([
      { path: 'b.Pet', position: ModelWireUse.response },
      { path: 'a.PetParam', position: ModelWireUse.request },
      { path: 'b.Pet', position: ModelWireUse.response },
      { path: 'a.Owner', position: ModelWireUse.request },
      { path: 'a.Owner', position: ModelWireUse.response },
    ]);

    expect(file).toEqual({
      path: surfacePositionsFilePath,
      content: '{\n  "a.Owner": "both",\n  "a.PetParam": "request",\n  "b.Pet": "response"\n}\n',
    });
  });
});
