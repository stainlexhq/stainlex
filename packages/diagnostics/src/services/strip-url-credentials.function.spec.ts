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
    ['no scheme and no path', 'bot:s3cret@github.com', 'github.com'],
    ['no scheme, on localhost', 'bot:s3cret@localhost/a', 'localhost/a'],
    ['no scheme, on an address', 'bot:s3cret@10.0.0.1:80/a', '10.0.0.1:80/a'],
    ['a password that starts like a port', 'https://bot:12/s3cret@h/a', 'https://h/a'],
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
    'http://localhost:4873/pkg@next',
    'http://registry:4873/@scope/pkg',
    'https://medium.com/@user/post',
    'https://{host}:{port}/users/@me',
    ['https://$', '{HOST}:$', '{PORT}/users/@me'].join(''),
    'https://<host>:<port>/users/@me',
    '{"url":"https://{h}:{p}/v1","contact":"dev@acme.example"}',
    '{"url":"https://h:x","contact":"dev@acme.example"}',
    'https://registry.npmjs.org/@scope/pkg@1.2.3',
    "see 'http://localhost:4873', or mail bob@example.com",
    'https://[::1]:8080/a@b',
    'https://h/a?b=c@d#e@f',
    'git@github.com:a/b.git',
    'npm:lodash@4.17.21: not found',
    'npm:lodash@latest',
    'npm:@scope/name@1.2.3',
    'alias:left-pad@1.3.0-beta.1',
    '@scope/name',
    'mailto:dev@acme.example/',
    'write to dev@acme.example, or bob@example.com',
    'redis:7@sha256:0123abcd',
    'at 12:30@home',
    'C:/Users/me/a@b/file.yml:12:3',
    'The option --target takes typescript or @scope/name.',
  ])('leaves %s alone', (text) => {
    expect(stripUrlCredentials(text)).toBe(text);
  });

  it('takes time in proportion to the text', () => {
    for (const run of ['https://h:x,', 'bot:s3,', '://a:', 'a:b:']) {
      const text = run.repeat(480_000 / run.length);
      const start = performance.now();
      stripUrlCredentials(text);

      // Quadratic work takes over ten seconds here.
      expect(performance.now() - start, run).toBeLessThan(3000);
    }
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
