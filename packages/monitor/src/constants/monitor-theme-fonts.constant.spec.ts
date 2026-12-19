import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { monitorThemeFonts } from './monitor-theme-fonts.constant.js';

/** The NOTICE that ships beside the fonts' licences, naming each file's source and SHA-256. */
const notice = readFileSync(new URL('../../fonts/NOTICE', import.meta.url), 'utf8');

describe('monitorThemeFonts (F48, task 1218)', () => {
  it('embeds each woff2 byte for byte as downloaded, as NOTICE records it', () => {
    expect(monitorThemeFonts.map((font) => font.family)).toEqual(['Host Grotesk', 'Martian Mono']);
    for (const font of monitorThemeFonts) {
      const bytes = Buffer.from(font.woff2Base64, 'base64');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      expect(bytes.subarray(0, 4).toString('latin1')).toBe('wOF2');
      expect(sha256).toBe(font.sha256);
      expect(notice).toContain(
        `SHA-256:   ${sha256} (${bytes.length.toLocaleString('en-US')} bytes)`,
      );
      expect(notice).toContain(`Source:    ${font.sourceUrl}`);
    }
  });
});
