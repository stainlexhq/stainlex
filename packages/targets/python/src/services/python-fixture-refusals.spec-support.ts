/**
 * What the writer refuses of each conformance fixture SDK today (task 417), exactly: a new refusal
 * or a lost one fails. Each is tagged by why it stands:
 * - 416: the webhook and WebSocket shapes task 416 refused, which design §5 re-owns (phase 3);
 * - finding: a shape M5a does not write that design §5 does not re-own, reported in the task 417
 *   report and kept refused rather than widened (P1);
 * - task 434: a pagination scheme no pinned Python SDK shows a page for, re-owned on F22 with its
 *   reason (ruling ON-65) and listed for gate 425 as a `notWritten` exception. Its methods are
 *   written; the scheme alone refuses the SDK;
 * - task 437: a server-sent event stream no param switches on, which no pinned Python SDK shows,
 *   re-owned on F22 the same way. JSON Lines methods are written;
 * - task 436: a header parameter and an `x-stainless-const` value, which no pinned Python SDK shows,
 *   re-owned on F22 the same way.
 */
export const refusalsByFixture: Readonly<Record<string, readonly string[]>> = {
  auth: [],
  'auth-legacy': [],
  'auth-oauth': [],
  'auth-shared-header': [
    // finding
    'security scheme SecondAuth: it writes the authorization header another scheme writes',
  ],
  basic: [],
  browser: [],
  'browser-dangerous-allow': [],
  'client-core': [
    // finding, every one; task 435 re-owns the first four on F22, no pinned Python SDK shows them
    'the client: server variables',
    'client option acme_version: a default value',
    'client option region: a server variable',
    'client option region: a default value',
  ],
  // task 425: client-core without its server variable and option defaults
  'client-core-static': [],
  'client-quiet': [
    // finding, every one; task 435 re-owns the first four on F22, no pinned Python SDK shows them
    'the client: server variables',
    'client option acme_version: a default value',
    'client option region: a server variable',
    'client option region: a default value',
  ],
  // task 425: client-quiet without its server variable and option defaults
  'client-quiet-static': [],
  pagination: [
    // task 434: no pinned Python SDK shows the page, re-owned on F22 for gate 425's notWritten list
    'pagination scheme link_page: the cursor_url kind, which no observed page covers',
    'pagination scheme numbered_page: a cursor without its page_number_param or current_page_number_field',
    'pagination scheme single_page: response field items is the whole body',
    'pagination scheme continuing_page: continue_on_empty_items, which no observed page overrides',
  ],
  // task 1336: the offset scheme of `pagination` alone, which Python writes since task 1326
  'pagination-offset': [],
  // task 425: pagination with only its cursor schemes
  'pagination-cursor': [],
  'pagination-single': [],
  // task 1381: one scheme per fixture; each refusal is lifted by its task (1383 to 1388)
  'pagination-body-cursor': [],
  'pagination-continue-on-empty': [
    'pagination scheme continuing_page: continue_on_empty_items, which no observed page overrides',
  ],
  'pagination-cursor-header': [
    'pagination scheme header_cursor_page: response field after_cursor is read from a header',
  ],
  'pagination-cursor-id': [],
  'pagination-cursor-page': [],
  'pagination-cursor-url': [
    'pagination scheme link_page: the cursor_url kind, which no observed page covers',
  ],
  'pagination-cursor-url-header': [
    'pagination scheme link_page: the cursor_url kind, which no observed page covers',
  ],
  'pagination-fake-page': [],
  'pagination-fake-page-array': [
    'pagination scheme single_page: response field items is the whole body',
  ],
  'pagination-nested': [
    'pagination scheme nested_cursor_page: response field cursor is nested in another field',
  ],
  'pagination-offset-no-total': [
    'pagination scheme offset_page: a cursor without its offset_count_param or offset_total_count_field',
  ],
  'pagination-page-number': [
    'pagination scheme numbered_page: a cursor without its page_number_param or current_page_number_field',
  ],
  'pagination-page-number-no-fields': [
    'pagination scheme numbered_page: a cursor without its page_number_param or current_page_number_field',
  ],
  parameters: [
    // M18 tasks 1330 and 1331's fixture: a header parameter, re-owned on F22 (task 436)
    'method pets.delete: parameter api_key: a header parameter',
    // M18 task 1335: a raw body beside a query parameter, which Python sends whole; task 1324 writes
    // only a map or array body sent whole, so this one is still F22's refusal
    'method pets.upload_image: a body sent whole, but for a map or an array in the params object',
  ],
  serialisation: [
    // task 436: no pinned Python SDK shows either, re-owned on F22 for gate 425's notWritten list
    'method items.issue: an x-stainless-const value',
    // task 425: no pinned Python SDK shows a sent default, re-owned on F22 like the rest
    'method items.count_default: parameter limit: a default sent by x-stainless-useDefault, which no pinned Python SDK shows',
    'method items.trace: parameter x-trace-id: a header parameter',
  ],
  'serialisation-repeat-dots': [
    // task 436: no pinned Python SDK shows either, re-owned on F22 for gate 425's notWritten list
    'method items.issue: an x-stainless-const value',
    // task 425: no pinned Python SDK shows a sent default, re-owned on F22 like the rest
    'method items.count_default: parameter limit: a default sent by x-stainless-useDefault, which no pinned Python SDK shows',
    'method items.trace: parameter x-trace-id: a header parameter',
  ],
  // task 425: serialisation without its constant, sent default and header parameter
  'serialisation-plain': [],
  'serialisation-plain-repeat-dots': [],
  // task 1324: an array body sent whole beside a keyword path parameter
  'serialisation-whole-body': [],
  streaming: [],
  'streaming-default': [
    // task 437: no pinned Python SDK shows the stream, re-owned on F22 for gate 425's notWritten list
    'method events.tail: a stream no param switches on, which no pinned Python SDK shows',
  ],
  // task 437: no pinned Python SDK shows the stream, re-owned on F22 for gate 425's notWritten list
  'streaming-handlers': [
    'method events.stream: a stream no param switches on, which no pinned Python SDK shows',
  ],
  // task 425: streaming-default with only its JSON Lines method
  'streaming-jsonl': [],
  uploads: [
    // finding
    'method forms.submit: a formUrlEncoded request body, which no pinned Python SDK shows',
  ],
  'uploads-repeat': [
    // finding
    'method forms.submit: a formUrlEncoded request body, which no pinned Python SDK shows',
  ],
  // task 425: uploads without its form body
  'uploads-files': [],
  'uploads-files-repeat': [],
  webhooks: [
    // 416
    'resource webhooks: more than one webhook-unwrap method',
    'resource webhooks: targets.python.options.standardwebhooks_extra_name is not set, and its default is UNCONFIRMED',
  ],
  websocket: [
    // 416
    'websocket method realtime.connect: not written yet, no observed Python SDK is a generic instance',
  ],
  'websocket-header-key': [
    // 416
    'websocket method realtime.connect: not written yet, no observed Python SDK is a generic instance',
  ],
};
