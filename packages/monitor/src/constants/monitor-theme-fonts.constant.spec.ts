import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { monitorThemeFonts } from './monitor-theme-fonts.constant.js';

describe('monitorThemeFonts (F48, task 1218)', () => {
  it('embeds each woff2 byte for byte as downloaded', () => {
    expect(monitorThemeFonts.map((font) => font.family)).toEqual(['Host Grotesk', 'Martian Mono']);
    for (const font of monitorThemeFonts) {
      const bytes = Buffer.from(font.woff2Base64, 'base64');
      expect(bytes.subarray(0, 4).toString('latin1')).toBe('wOF2');
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(font.sha256);
    }
  });
});
