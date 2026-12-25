import { YamlEditService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { MigrationRewriteService } from './migration-rewrite.service.js';

const service = new MigrationRewriteService(new YamlEditService());
const stainlexModeline =
  '# yaml-language-server: $schema=https://stainlex.dev/schema/stainlex.json';
const body = '# a comment\norganization:\n  name: acme\n';

describe('MigrationRewriteService.rewriteModeline', () => {
  it.each([
    '# yaml-language-server: $schema=https://app.stainless.com/config.schema.json',
    '# yaml-language-server: $schema=https://app.stainlessapi.com/config-internal.schema.json',
  ])('replaces the Stainless modeline %s', (modeline) => {
    expect(service.rewriteModeline(`${modeline}\n${body}`)).toBe(`${stainlexModeline}\n${body}`);
  });

  it('adds the modeline as line 1 when there is none', () => {
    expect(service.rewriteModeline(body)).toBe(`${stainlexModeline}\n${body}`);
  });

  it('keeps a stainlex modeline and a modeline naming another schema', () => {
    const otherModeline = '# yaml-language-server: $schema=./local.schema.json';

    expect(service.rewriteModeline(`${stainlexModeline}\n${body}`)).toBe(
      `${stainlexModeline}\n${body}`,
    );
    expect(service.rewriteModeline(`${otherModeline}\n${body}`)).toBe(`${otherModeline}\n${body}`);
  });

  it('keeps CRLF and mixed line endings, giving an added line the ending of line 1', () => {
    expect(
      service.rewriteModeline(
        '# yaml-language-server: $schema=https://app.stainless.com/config.schema.json\r\na: 1\nb: 2\r\n',
      ),
    ).toBe(`${stainlexModeline}\r\na: 1\nb: 2\r\n`);
    expect(service.rewriteModeline('a: 1\r\nb: 2\n')).toBe(`${stainlexModeline}\r\na: 1\r\nb: 2\n`);
  });

  it('adds the modeline to an empty file', () => {
    expect(service.rewriteModeline('')).toBe(`${stainlexModeline}\n`);
  });
});
