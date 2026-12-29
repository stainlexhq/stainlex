import { RouteScope } from '../enums/route-scope.enum.js';

/** Every fixed word of the screen "API" (F50, D264; look guide §9). */
export const apiScreenWords = {
  title: 'API',
  note: 'Report problems, set a status and plan downtime from your own scripts. Paths and names are those of the Statuspage API, so a script written for it needs a new address and a new key.',
  download: 'Download openapi.json',
  copy: 'Copy',
  start: {
    title: 'Start here',
    address: 'Address',
    pageId: 'Page id',
    key: 'Key',
    makeKey: 'Make a key',
    makeKeyMore: 'under People and keys. It is shown once.',
    askForKey: 'Ask an owner of this page for one. Owners make them under People and keys.',
    firstCall: 'Your first call',
    tryIt: 'Try it on this page',
    placeholders: (key: string): string =>
      `Put your key in place of ${key}. Never write a key into code that others can read.`,
  },
  search: {
    label: 'Find a call or a field',
    button: 'Find',
    none: (text: string): string => `No call has "${text}" in it.`,
    all: 'Show all calls',
  },
  rules: {
    title: 'What holds for every call',
    limit: 'Limit',
    limitText: (calls: number): string =>
      `${String(calls)} calls a minute for each key. After that the answer is 429, and Retry-After says how many seconds to wait.`,
    scopes: 'Keys',
    scopesText:
      'A read key only reads. A write key also changes things. An admin key can do all of it.',
    bodies: 'Bodies',
    bodiesText:
      'JSON, or a form with names like component[status]. Send the matching Content-Type.',
    size: 'Size',
    sizeText: (kilobytes: number, entries: number): string =>
      `A body has ${String(kilobytes)} KB at most, and a list ${String(entries)} entries at once.`,
    repeats: 'Repeats',
    repeatsText:
      'Send the same Idempotency-Key with a change that you try again, and it is made once.',
    errors: 'Errors',
    errorsText: 'JSON with one key, message. It says what is wrong and what helps.',
  },
  file: {
    title: 'For Postman and SDKs',
    text: 'openapi.json describes every call in the OpenAPI 3.1 format. Import it into Postman, or make an SDK of it with stainlex, which finds nothing wrong in it. The config that stainlex init guesses for it needs a few corrections first.',
  },
  call: {
    scope: {
      [RouteScope.read]: 'Any key',
      [RouteScope.write]: 'Needs a write key',
      [RouteScope.admin]: 'Needs an admin key',
    },
    command: 'Command',
    commandHint: 'For a Unix shell. Put your key and your ids in place of the words in capitals.',
    changes:
      'This changes your live page, so it is not sent from here. Copy it and run it yourself.',
    harmless: 'This answers with a preview and changes nothing. Copy it and run it yourself.',
    withoutBody: 'Without a body',
    parameters: 'Parameters',
    inPlace: { path: 'in the path', query: 'after the ?', header: 'a header' },
    body: 'What you send',
    bodyOptional: 'The call works without a body, too.',
    answer: 'What comes back',
    fields: 'All fields',
    inside: 'Its fields',
    errors: 'When it does not work',
    oneOf: 'One of',
  },
  trial: {
    title: 'Try it',
    text: 'Only calls that read can be sent from here. You see what your key may see.',
    noScript: 'Trying a call needs JavaScript. The command above does the same.',
    call: 'Call',
    key: 'Your key',
    keyHint: 'It stays in this field until you leave the page, and goes nowhere but to this API.',
    send: 'Send',
    answer: 'The answer',
  },
} as const;
