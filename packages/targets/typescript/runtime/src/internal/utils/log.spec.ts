import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { BaseStainlexClient } from '../../client-base';
import type { FinalRequestOptions } from '../request-options';
import {
  formatRequestDetails,
  logAttemptStart,
  logConnectionFailure,
  logFailedResponse,
  logResponse,
  logRetriedResponse,
  readLogLevel,
  redactURL,
  writeLog,
  type Logger,
  type LogLevel,
} from './log';

/** A logger that records each line as its level and message, then its details as JSON. */
type RecordingLogger = Logger & { lines: string[] };

/** A stand-in client with a recording logger. */
type LoggedClient = { client: BaseStainlexClient; logger: RecordingLogger };

/** A text, and what a log line shows of it. */
type LoggedText = { text: string; logged: string };

/** A text that can be slow to read: a unit over and over, then as many closings, with two others between. */
type LongText = { prefix: string; unit: string; suffix: string; closing: string };

/** The names, addresses and texts that the four targets' logs are tested with. */
type LogSecretCases = {
  ownQueryName: string;
  ownHeaderName: string;
  secretNames: string[];
  shownNames: string[];
  secretHeaders: string[];
  shownHeaders: string[];
  addresses: LoggedText[];
  texts: LoggedText[];
  longTextLength: number;
  longTexts: LongText[];
};

const cases = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../../../../../test/fixtures/log-secrets/cases.json', import.meta.url)),
    'utf8',
  ),
) as LogSecretCases;

/** Builds a logger that records `<level> <message> <details as JSON>` for each line. */
function recordLines(): RecordingLogger {
  const lines: string[] = [];
  const recordAt =
    (level: string) =>
    (message: string, ...rest: unknown[]): void => {
      lines.push([`${level} ${message}`, ...rest.map((value) => JSON.stringify(value))].join(' '));
    };
  return {
    lines,
    error: recordAt('error'),
    warn: recordAt('warn'),
    info: recordAt('info'),
    debug: recordAt('debug'),
  };
}

/** Builds a stand-in client with a recording logger at the level given. */
function clientAt(logLevel: LogLevel): LoggedClient {
  const logger = recordLines();
  return { client: new BaseStainlexClient({ logger, logLevel, bearerToken: 'k' }), logger };
}

describe('readLogLevel', () => {
  it('gives each level back, and nothing for a source that gives none', () => {
    const { client } = clientAt('warn');

    expect(
      ['off', 'error', 'warn', 'info', 'debug'].map((level) => readLogLevel(level, 'x', client)),
    ).toEqual(['off', 'error', 'warn', 'info', 'debug']);
    expect(readLogLevel(undefined, 'x', client)).toBeUndefined();
    expect(readLogLevel('', 'x', client)).toBeUndefined();
  });

  it('hypeman-ts-22f83f9d H1: warns about a bad value in the reference words, naming its source, and ignores it', () => {
    const { client, logger } = clientAt('warn');

    expect(readLogLevel('loud', 'ClientOptions.logLevel', client)).toBeUndefined();
    expect(logger.lines).toEqual([
      'warn ClientOptions.logLevel was set to "loud", expected one of ["off","error","warn","info","debug"]',
    ]);
  });
});

describe('writeLog', () => {
  it('writes the lines at the client level and above, and nothing below it', () => {
    const { client, logger } = clientAt('info');

    writeLog(client, 'debug', 'd');
    writeLog(client, 'info', 'i', { at: 1 });
    writeLog(client, 'warn', 'w');
    writeLog(client, 'error', 'e');

    expect(logger.lines).toEqual(['info i {"at":1}', 'warn w', 'error e']);
  });

  it('writes nothing at off', () => {
    const { client, logger } = clientAt('off');

    writeLog(client, 'error', 'e');

    expect(logger.lines).toEqual([]);
  });
});

/** An SDK whose API key travels in the query. */
const apiKeyNames = { headers: [], queries: ['api_key'] };

/** An SDK without an API key. */
const noNames = { headers: [], queries: [] };

describe('formatRequestDetails', () => {
  it('writes *** for authorization, cookie, set-cookie and each redacted name, in any case', () => {
    const headers = new Headers({
      Authorization: 'Basic dTpw',
      Cookie: 'a=1',
      'X-Api-Key': 'secret',
      Accept: 'application/json',
    });

    expect(formatRequestDetails({ headers }, { headers: ['x-api-KEY'], queries: [] }).headers).toEqual({
      authorization: '***',
      cookie: '***',
      'x-api-key': '***',
      accept: 'application/json',
    });
    expect(formatRequestDetails({ headers: { 'x-api-key': 'secret' } }, noNames).headers).toEqual({
      'x-api-key': 'secret',
    });
  });

  it('writes *** for a set-cookie response header', () => {
    const response = new Response(null, { headers: { 'Set-Cookie': 'session=s3cret' } });

    expect(formatRequestDetails({ headers: response.headers }, noNames).headers).toEqual({
      'set-cookie': '***',
    });
  });

  it('drops the options headers, which can carry a credential', () => {
    const options: FinalRequestOptions = {
      method: 'post',
      path: '/oauth/token',
      headers: { Authorization: 'Basic dTpw' },
    };

    expect(formatRequestDetails({ options }, noNames).options).toEqual({
      method: 'post',
      path: '/oauth/token',
    });
    expect(options.headers).toEqual({ Authorization: 'Basic dTpw' });
  });

  it('writes *** for a redacted name in the call query and in an object or form body', () => {
    const query: FinalRequestOptions = {
      method: 'get',
      path: '/x',
      query: { api_key: 'secret', limit: 1 },
    };
    const json: FinalRequestOptions = {
      method: 'post',
      path: '/x',
      body: { API_KEY: 'secret', name: 'n' },
    };
    const form: FinalRequestOptions = {
      method: 'post',
      path: '/x',
      body: new URLSearchParams([
        ['api_key', 'secret'],
        ['grant_type', 'client_credentials'],
      ]),
    };

    expect(formatRequestDetails({ options: query }, apiKeyNames).options?.query).toEqual({
      api_key: '***',
      limit: 1,
    });
    expect(formatRequestDetails({ options: json }, apiKeyNames).options?.body).toEqual({
      API_KEY: '***',
      name: 'n',
    });
    expect(formatRequestDetails({ options: form }, apiKeyNames).options?.body).toBe(
      'api_key=***&grant_type=client_credentials',
    );
    expect(query.query).toEqual({ api_key: 'secret', limit: 1 });
  });

  it('writes *** for a redacted name nested in a body object or array, and keeps the rest', () => {
    const options: FinalRequestOptions = {
      method: 'post',
      path: '/x',
      body: { user: { Api_Key: 'secret', name: 'n' }, items: [{ api_key: 'secret', id: 1 }, 'text', 2] },
    };

    expect(formatRequestDetails({ options }, apiKeyNames).options?.body).toEqual({
      user: { Api_Key: '***', name: 'n' },
      items: [{ api_key: '***', id: 1 }, 'text', 2],
    });
    expect(options.body).toEqual({
      user: { Api_Key: 'secret', name: 'n' },
      items: [{ api_key: 'secret', id: 1 }, 'text', 2],
    });
  });

  it('writes a body nested deeper than the walk goes as *** whole', () => {
    let deep: Record<string, unknown> = { api_key: 'secret' };
    for (let level = 0; level < 12; level++) {
      deep = { next: deep };
    }
    const options: FinalRequestOptions = { method: 'post', path: '/x', body: deep };

    expect(JSON.stringify(formatRequestDetails({ options }, apiKeyNames).options?.body)).not.toContain(
      'secret',
    );
  });

  it('writes *** for a redacted name in a top-level array body', () => {
    const options: FinalRequestOptions = {
      method: 'post',
      path: '/x',
      body: [{ api_key: 'secret', id: 1 }],
    };

    expect(formatRequestDetails({ options }, apiKeyNames).options?.body).toEqual([{ api_key: '***', id: 1 }]);
  });

  it('writes a cyclic reference as [Circular], and walks many self-references fast', () => {
    const cyclic: Record<string, unknown> = { api_key: 'secret', name: 'n' };
    for (let key = 0; key < 10; key++) {
      cyclic[`self${key}`] = cyclic;
    }
    const options: FinalRequestOptions = { method: 'post', path: '/x', body: cyclic };
    const started = Date.now();

    const body = formatRequestDetails({ options }, apiKeyNames).options?.body;

    expect(Date.now() - started).toBeLessThan(500);
    expect(body).toMatchObject({ api_key: '***', name: 'n', self0: '[Circular]' });
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('walks a shared, non-cyclic reference once and redacts it each place it appears', () => {
    const shared = { api_key: 'secret' };
    const options: FinalRequestOptions = { method: 'post', path: '/x', body: { a: shared, b: shared } };

    expect(formatRequestDetails({ options }, apiKeyNames).options?.body).toEqual({
      a: { api_key: '***' },
      b: { api_key: '***' },
    });
  });

  it('keeps a __proto__ key of a parsed body as an own entry', () => {
    const options: FinalRequestOptions = {
      method: 'post',
      path: '/x',
      body: JSON.parse('{"__proto__":{"api_key":"secret"},"n":1}') as object,
    };

    const body = formatRequestDetails({ options }, apiKeyNames).options?.body;

    expect(JSON.stringify(body)).toBe('{"__proto__":{"api_key":"***"},"n":1}');
  });

  it('walks an object of any class as it is sent, and one without a prototype (I3)', () => {
    class SessionInput {
      visible = 1;
      client_secret = 's3cret';
    }
    class Wrapped {
      toJSON(): object {
        return { visible: 1, access_token: 's3cret' };
      }
    }
    const bare = Object.assign(Object.create(null) as object, { visible: 1, refresh_token: 's3cret' });
    for (const [body, name] of [
      [new SessionInput(), 'client_secret'],
      [new Wrapped(), 'access_token'],
      [bare, 'refresh_token'],
    ] as const) {
      for (const [sent, logged] of [
        [body, { visible: 1, [name]: '***' }],
        [{ nested: [body] }, { nested: [{ visible: 1, [name]: '***' }] }],
      ] as const) {
        const options: FinalRequestOptions = { method: 'post', path: '/x', body: sent };

        expect(formatRequestDetails({ options }, noNames).options?.body).toEqual(logged);
      }
    }
  });

  it('calls toJSON once, as JSON.stringify does', () => {
    const input = {
      visible: 1,
      client_secret: 's3cret',
      toJSON(): object {
        return this;
      },
    };
    const options: FinalRequestOptions = { method: 'post', path: '/x', body: { input } };

    expect(JSON.parse(JSON.stringify(formatRequestDetails({ options }, noNames).options?.body))).toEqual({
      input: { visible: 1, client_secret: '***' },
    });
  });

  it('keeps a file, bytes and a stream of a body as they are, unread', () => {
    const values = [
      new Blob(['a']),
      new Uint8Array(1),
      new ArrayBuffer(1),
      new ReadableStream(),
      Readable.from(['a']),
    ];
    for (const value of values) {
      const options: FinalRequestOptions = { method: 'post', path: '/x', body: value };

      expect(formatRequestDetails({ options }, noNames).options?.body).toBe(value);
    }
  });

  it('keeps a nested value that is not a plain object or array as it is', () => {
    const when = new Date(0);
    const options: FinalRequestOptions = { method: 'post', path: '/x', body: { when, n: null } };

    expect(formatRequestDetails({ options }, apiKeyNames).options?.body).toEqual({ when, n: null });
  });

  it('writes *** for a redacted query parameter of the URL, in any case, and keeps the rest as sent', () => {
    expect(
      formatRequestDetails({ url: 'https://api.example.invalid/x?a=%5B1%5D&API_KEY=secret#top' }, apiKeyNames)
        .url,
    ).toBe('https://api.example.invalid/x?a=%5B1%5D&API_KEY=***#top');
  });

  it('writes *** for a redacted query value inside a message', () => {
    expect(
      formatRequestDetails(
        { message: 'fetch failed: https://api.example.invalid/x?api_key=secret&b=1 refused' },
        apiKeyNames,
      ).message,
    ).toBe('fetch failed: https://api.example.invalid/x?api_key=***&b=1 refused');
  });

  it('writes *** for a redacted query value inside a message when the name is percent-encoded', () => {
    expect(
      formatRequestDetails(
        { message: 'failed: /x?api%5Fkey=secret&API%5fKEY=s2&b=1 and /y?a=1&api_key=s3 /z?my+key=s4' },
        { headers: [], queries: ['api_key', 'my key'] },
      ).message,
    ).toBe('failed: /x?api%5Fkey=***&API%5fKEY=***&b=1 and /y?a=1&api_key=*** /z?my+key=***');
  });

  describe.each(['access_token', 'refresh_token', 'client_secret', 'authorization', 'Client_Secret'])(
    'the field %s, which holds a secret in any API',
    (name) => {
      /** What a line prints of a body, as text. */
      const printBody = (body: unknown): string => {
        const options = { method: 'post', path: '/x', body } as FinalRequestOptions;
        const printed: unknown = formatRequestDetails({ options }, noNames).options?.body;
        return printed instanceof FormData ? JSON.stringify([...printed]) : JSON.stringify(printed);
      };

      it.each([
        ['an object body', { visible: 1, items: [{ [name]: 's3cret' }] }],
        ['an object value', { visible: 1, [name]: { access_token: 's3cret' } }],
        ['a form body', new URLSearchParams({ visible: '1', [name]: 's3cret', [`auth[${name}]`]: 's3cret' })],
        ['a JSON text', `{"visible":1,"items":[{"${name}":"s3cret"}]}`],
        ['a cut JSON text', `{"visible":1,"${name}":"s3cre`],
        ['a form text', `${name}=s3cret&visible=1&auth[${name}]=s3cret`],
      ])('is *** in %s', (_form, body) => {
        const printed = printBody(body);

        expect(printed).not.toContain('s3cre');
        expect(printed).toContain('***');
        expect(printed).toContain('visible');
      });

      it('is *** in a multipart body, whose own copy is kept', () => {
        const body = new FormData();
        body.append('visible', '1');
        body.append(`auth[${name}]`, 's3cret');

        expect(printBody(body)).toBe(`[["visible","1"],["auth[${name}]","***"]]`);
        expect(body.get(`auth[${name}]`)).toBe('s3cret');
      });

      it('is *** in a query, an address, a header and a message', () => {
        const query = { visible: 1, [name]: 's3cret' };
        const options: FinalRequestOptions = { method: 'get', path: '/x', query };
        const details = formatRequestDetails(
          {
            options,
            url: `https://api.example.invalid/x?visible=1&${name}=s3cret`,
            headers: { [`x-acme-${name}`.replace(/_/g, '-')]: 's3cret', [name]: 's3cret', visible: '1' },
            message: `visible: ${name}=s3cret&b=1`,
          },
          noNames,
        );

        expect(JSON.stringify(details)).not.toContain('s3cret');
        expect(JSON.stringify(details).match(/visible/g)).toHaveLength(4);
      });
    },
  );

  it('prints retryOfRequestLogID as retryOf, and only when it is set', () => {
    expect(formatRequestDetails({ retryOfRequestLogID: 'log_1' }, noNames)).toEqual({ retryOf: 'log_1' });
    expect(formatRequestDetails({ retryOfRequestLogID: undefined }, noNames)).toEqual({});
  });
});

describe('the cases that every target logs alike', () => {
  const names = { headers: [cases.ownHeaderName], queries: [cases.ownQueryName] };

  /** What a line prints of a body sent as text, of the same text in a header, and in a message. */
  const printText = (text: string): unknown[] => {
    const options: FinalRequestOptions = { method: 'post', path: '/x', body: text };
    const details = formatRequestDetails({ options, headers: { 'x-echo': text }, message: text }, names);
    return [
      details.options?.body,
      new Map(Object.entries(details.headers ?? {})).get('x-echo'),
      details.message,
    ];
  };

  it.each(cases.secretNames)('hides the value of %s', (name) => {
    expect(printText(`{"${name}":"s3cret","n":"KEEP"}`)).toEqual(
      Array(3).fill(`{"${name}":"***","n":"KEEP"}`),
    );
    expect(printText(`n=KEEP&${name}=s3cret`)).toEqual(Array(3).fill(`n=KEEP&${name}=***`));
    const options: FinalRequestOptions = { method: 'get', path: '/x', query: { [name]: 's3cret' } };
    expect(formatRequestDetails({ options }, names).options?.query).toEqual({ [name]: '***' });
  });

  it.each(cases.shownNames)('shows the value of %s', (name) => {
    for (const text of [`{"${name}":"5"}`, `${name}=5`]) {
      expect(printText(text)).toEqual([text, text, text]);
    }
  });

  it.each(cases.texts)('logs $text as $logged', ({ text, logged }) => {
    expect(printText(text)).toEqual([logged, logged, logged]);
  });

  it.each(cases.addresses)('logs the address $text as $logged', ({ text, logged }) => {
    const options: FinalRequestOptions = { method: 'get', path: text };
    const details = formatRequestDetails({ options, url: text, headers: { location: text } }, names);

    expect([details.options?.path, details.url, details.headers]).toEqual([
      logged,
      logged,
      { location: logged },
    ]);
  });

  it('hides the headers that hold a secret, and no other', () => {
    const toHeaders = (headerNames: string[], value: string): Record<string, string> =>
      Object.fromEntries(headerNames.map((name) => [name, value]));

    expect(
      formatRequestDetails({ headers: toHeaders(cases.secretHeaders, 's3cret') }, names).headers,
    ).toEqual(toHeaders(cases.secretHeaders, '***'));
    expect(formatRequestDetails({ headers: toHeaders(cases.shownHeaders, '5') }, names).headers).toEqual(
      toHeaders(cases.shownHeaders, '5'),
    );
  });

  it.each(cases.longTexts)('reads $prefix, $unit over and over and $suffix in linear time', (parts) => {
    const { prefix, unit, suffix, closing } = parts;
    const count = Math.floor(cases.longTextLength / (unit.length + closing.length));
    const text = `${prefix}${unit.repeat(count)}${suffix}${closing.repeat(count)}`;
    const options: FinalRequestOptions = { method: 'post', path: text, body: { field: text, [text]: 1 } };
    const start = performance.now();

    formatRequestDetails({ options, url: text, headers: { 'x-echo': text }, message: text }, names);

    expect(performance.now() - start).toBeLessThan(5000);
  });

  it('hides a secret in a text part of a multipart body', () => {
    const body = new FormData();
    body.append('metadata', '{"access_token":"s3cret","n":"KEEP"}');
    const options: FinalRequestOptions = { method: 'post', path: '/x', body };

    const printed = formatRequestDetails({ options }, names).options?.body as FormData;
    expect(printed.get('metadata')).toBe('{"access_token":"***","n":"KEEP"}');
  });
});

describe('redactURL', () => {
  it('keeps a URL without a query, and a text that is not a URL', () => {
    expect(redactURL('https://api.example.invalid/x', ['api_key'])).toBe('https://api.example.invalid/x');
    expect(redactURL('', ['api_key'])).toBe('');
  });

  it('matches an encoded name and leaves a pair without a value', () => {
    expect(redactURL('/x?api%5Fkey=s&api_key', ['api_key'])).toBe('/x?api%5Fkey=***&api_key');
  });
});

describe('a client whose level lets no line through', () => {
  /** Fails when a line would print it. */
  const failWhenRead = (): never => {
    throw new Error('the log read what it does not print');
  };

  it.each([
    ['off', 0],
    ['warn', 0],
    ['info', 4],
  ] as const)('at %s reads no path, header, body or message for a debug line', (level, lineCount) => {
    const { client, logger } = clientAt(level);
    const body = Object.defineProperty({ toJSON: failWhenRead }, 'field', {
      enumerable: true,
      get: failWhenRead,
    });
    const options: FinalRequestOptions = { method: 'post', path: '/x', body };
    const headers = Object.defineProperty(new Headers(), 'forEach', { value: failWhenRead });
    const response = new Response('{}');
    Object.defineProperty(response.headers, 'forEach', { value: failWhenRead });
    const start = {
      options,
      url: 'https://api.example.invalid/x?api_key=s3cret',
      headers,
      retryOfRequestLogID: undefined,
    };

    const attempt = logAttemptStart(client, apiKeyNames, start);
    logResponse(attempt, response);
    logRetriedResponse(attempt, response, 1);
    logFailedResponse(attempt, response, false, 'a');
    logConnectionFailure(
      attempt,
      Object.defineProperty(new Error(), 'message', { get: failWhenRead }),
      false,
      1,
    );

    expect(logger.lines).toHaveLength(lineCount);
    expect(logger.lines.join(' ')).not.toContain('s3cret');
  });
});

describe('response lines', () => {
  it('print the response URL and its set-cookie header redacted', () => {
    const { client, logger } = clientAt('debug');
    const options: FinalRequestOptions = { method: 'get', path: '/x' };
    const attempt = logAttemptStart(client, apiKeyNames, {
      options,
      url: 'https://api.example.invalid/x?api_key=sent',
      headers: new Headers(),
      retryOfRequestLogID: undefined,
    });
    const response = new Response('{}', { headers: { 'set-cookie': 'session=s3cret' } });
    Object.defineProperty(response, 'url', {
      value: 'https://api.example.invalid/x?api_key=answered',
    });

    logResponse(attempt, response);

    const text = logger.lines.join(' ');
    expect(text).toContain('https://api.example.invalid/x?api_key=***');
    expect(text).toContain('"set-cookie":"***"');
    expect(text).not.toContain('sent');
    expect(text).not.toContain('answered');
    expect(text).not.toContain('s3cret');
  });
});
