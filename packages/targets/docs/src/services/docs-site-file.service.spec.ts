import type { ISdkJson } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { SdkJsonMissingException } from '../exceptions/sdk-json-missing.exception.js';
import { DocsSiteFileService } from './docs-site-file.service.js';

/** An SDKJSON whose maps are not in alphabetical order. */
const sdkJson: ISdkJson = {
  name: 'Acme',
  kind: 'spec',
  security_schemes: [],
  resources: {},
  diagnostics: {},
  metadata: {},
  readme: { typescript: '# TypeScript\n', python: '# Python\n' },
  decls: {},
  snippets: {},
  snippetResponses: {},
  docs: { languages: ['typescript', 'python', 'http'] },
};

/** The generated data of the docs site (M20 task 1552). */
describe('DocsSiteFileService', () => {
  const service = new DocsSiteFileService();

  it('writes sdk.json with two-space indents and one final newline, in the order of the model', () => {
    const file = service.buildSdkJsonFile(sdkJson);

    expect(file).toEqual({
      path: 'src/stainlex/sdk.json',
      content: `${JSON.stringify(sdkJson, null, 2)}\n`,
    });
    expect(file.content.indexOf('"typescript"')).toBeLessThan(file.content.indexOf('"python"'));
  });

  it('refuses to write a site with no SDKJSON, an internal fault', () => {
    expect(() => service.buildSdkJsonFile(null)).toThrow(SdkJsonMissingException);
  });

  it('says in the owned folder who owns it and how to change it', () => {
    const { path, content } = service.buildReadmeFile('1.2.3');

    expect(path).toBe('src/stainlex/README.md');
    expect(content).toContain('stainlex 1.2.3');
    expect(content).toContain('Do not edit');
    expect(content).toContain('stainlex build');
    for (const command of ['npm install', 'npm run dev', 'npm run build']) {
      expect(content).toContain(`\`${command}\``);
    }
    expect(content).toContain('`scaffoldFiles` in `stainlex-files.json`');
  });
});
