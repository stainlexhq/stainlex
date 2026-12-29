import { createSourcePositionsModule } from '@stainlex/source-positions';
import { StatusConfigPart } from '@stainlex/status';
import { describe, expect, it } from 'vitest';

import { createStatusConfigReader } from './status-config.wiring.js';

describe('createStatusConfigReader (F50, task 1739)', () => {
  it('checks a file against the schema that status schema prints', () => {
    const reader = createStatusConfigReader(createSourcePositionsModule().yamlSourceService);

    const { config, offParts, diagnostics } = reader.load({
      path: 'status.yml',
      bytes: new TextEncoder().encode(
        'publicUrl: https://status.example.com\npublishTo: ./page\nnope: 1\n',
      ),
      directory: '/work',
      environment: {},
    });

    expect(config).toEqual({
      publicUrl: 'https://status.example.com',
      publishTo: './page',
      trustedProxies: 0,
    });
    expect(offParts).toEqual([StatusConfigPart.admin]);
    expect(diagnostics.map(({ message }) => message.split('.')[0])).toEqual([
      'adminUrl is missing',
      'nope is not a setting of status',
    ]);
  });
});
