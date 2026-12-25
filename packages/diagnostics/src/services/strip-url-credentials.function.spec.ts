import { describe, expect, it } from 'vitest';

import { diagnosticCatalogue } from '../constants/diagnostic-catalogue.constant.js';
import { DiagnosticSeverity } from '../enums/diagnostic-severity.enum.js';
import { DomainException } from '../exceptions/domain.exception.js';
import { DiagnosticCollector } from './diagnostic-collector.service.js';
import { stripUrlCredentials } from './strip-url-credentials.function.js';

/** A deliberate failure whose message quotes a URL. */
class QuotingException extends DomainException {
  readonly code = 'quoting';

  readonly exitCode = 1;

  constructor(readonly url: string) {
    super(`git push ${url} failed`);
  }
}

describe('stripUrlCredentials', () => {
  it.each([
    [
      'a user and a password',
      'https://bot:s3cret@github.com/a/b.git',
      'https://github.com/a/b.git',
    ],
    ['a token as the user name', 'https://ghp_s3cret@github.com/a/b', 'https://github.com/a/b'],
    ['a password alone', 'https://:s3cret@h/a', 'https://h/a'],
    ['a percent-encoded secret', 'https://bot:s3cret%40%2F%3A@h/a', 'https://h/a'],
    ['a percent-encoded separator', 'https://bot%3As3cret@h/a', 'https://h/a'],
    ['a raw @ in the password', 'https://bot:s3@cret@h/a', 'https://h/a'],
    ['a raw slash in the password', 'https://bot:s3/cret@h/a', 'https://h/a'],
    ['a raw ? and # in the password', 'https://bot:s3?c#ret@h/a', 'https://h/a'],
    ['another scheme', 'ftp://bot:s3cret@h/acme/sdk', 'ftp://h/acme/sdk'],
    ['ssh with a password', 'ssh://git:s3cret@h:22/a/b', 'ssh://h:22/a/b'],
    ['upper case', 'HTTPS://BOT:S3CRET@H/a', 'HTTPS://H/a'],
    ['no host after it', 'https://bot:s3cret@', 'https://'],
    ['no scheme', 'bot:s3cret@github.com/a/b', 'github.com/a/b'],
    ['a port after it', 'https://bot:s3cret@h:8443/a', 'https://h:8443/a'],
  ])('removes %s', (_label, url, expected) => {
    expect(stripUrlCredentials(url)).toBe(expected);
    expect(stripUrlCredentials(`fatal: unable to access '${url}': denied`)).toBe(
      `fatal: unable to access '${expected}': denied`,
    );
  });

  it('removes it from every URL of a text', () => {
    expect(stripUrlCredentials('https://a:s3@h/x then\nhttps://b:cr@h/y')).toBe(
      'https://h/x then\nhttps://h/y',
    );
  });

  it.each([
    'https://github.com/a/b',
    'http://localhost:4873/@scope/pkg',
    'https://registry.npmjs.org/@scope/pkg@1.2.3',
    "see 'http://localhost:4873', or mail bob@example.com",
    'https://[::1]:8080/a@b',
    'https://h/a?b=c@d#e@f',
    'git@github.com:a/b.git',
    'npm:left-pad@1.3.0',
    'C:/Users/me/a@b/file.yml:12:3',
    'The option --target takes typescript or @scope/name.',
  ])('leaves %s alone', (text) => {
    expect(stripUrlCredentials(text)).toBe(text);
  });

  it('is applied to every deliberate failure, its stack included', () => {
    const error = new QuotingException('https://bot:s3cret@h/a');

    expect(error.message).toBe('git push https://h/a failed');
    expect(error.stack).not.toContain('s3cret');
  });

  it('is applied to every diagnostic', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const file = 'https://bot:s3cret@h/openapi.yml';
    collector.add({
      code: 'Config/UndocumentedKey',
      severity: DiagnosticSeverity.warning,
      message: `read ${file}`,
      location: {
        spec: { file, line: 1, column: 1, jsonPointer: '' },
        config: null,
        surface: null,
      },
      target: null,
      fix: `fetch ${file}`,
      detail: `from ${file}`,
    });

    expect(JSON.stringify(collector.list())).not.toContain('s3cret');
    expect(collector.list()[0]?.location.spec?.file).toBe('https://h/openapi.yml');
  });
});
