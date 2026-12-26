import { readFileSync } from 'node:fs';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { YamlSourceService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { ReleaseConfigService } from '../services/release-config.service.js';
import { ReleaseJsonService } from '../services/release-json.service.js';
import { releaseCliGuideUrl, releaseTokenVariable } from './release-cli-guide.constant.js';

describe('the page on the release of a CLI', () => {
  const path = releaseCliGuideUrl.replace(/^.*\/blob\/main\//u, '');
  const guide = readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');

  it('gives a release-please config the release reads without a finding', () => {
    const example = /```json\n([^`]+)```/u.exec(guide)?.[1] ?? '';
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const configs = new ReleaseConfigService(new ReleaseJsonService(), new YamlSourceService());

    configs.read(example, 'release-please-config.json', collector);

    expect(collector.list()).toEqual([]);
    expect(example).toContain('"extra-files": ["pkg/cmd/version.go"]');
  });

  it('names the secret the workflows read', () => {
    expect(guide).toContain(releaseTokenVariable);
  });
});
