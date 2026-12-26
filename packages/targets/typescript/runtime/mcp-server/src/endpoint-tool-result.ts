import { sandboxLimits } from './code-limits.js';
import { quoteResults } from './docs-markdown.js';
import { endpointLimits } from './endpoint-limits.js';
import { AnswerLimitError } from './endpoint-request-guard.js';
import type { SecretMask } from './secret-mask.js';

/** One part of a tool's result, as MCP has it. */
type EndpointContent =
  | { type: 'text'; text: string }
  | { type: 'image' | 'audio'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; mimeType: string; blob: string } };

/** The result of a tool. What the API said is quoted, or a file; every other text is the server's own words. */
export type EndpointResult = { isError?: boolean; content: EndpointContent[] };

/** A page of a list, as the SDK gives it. */
interface Page {
  body: unknown;
  hasNextPage: () => boolean;
}

/** A stream of events, as the SDK gives it. */
interface EventStream extends AsyncIterable<unknown> {
  controller: AbortController;
}

/** The media types that a model reads as text, though a method gives them as a file. */
const textTypePattern = /^text\/|^application\/(?:json|xml|yaml|x-ndjson|jsonl)$|\+(?:json|xml|yaml)$/;

/** Every control character but the ones that shape a text. */
const controlCharacterPattern = /[^\P{Cc}\t\n]/gu;

/**
 * Turns what a method of the SDK gave into the result of its tool.
 *
 * @throws whatever reading the answer throws, such as a lost connection.
 */
export async function toEndpointResult(
  value: unknown,
  toolName: string,
  mask: SecretMask,
): Promise<EndpointResult> {
  if (value instanceof Response) {
    return toFileResult(value, toolName, mask);
  }
  if (isEventStream(value)) {
    const { events, notice } = await collectEvents(value);
    return toTextResult(`[${events.join(',\n')}]`, mask, notice);
  }
  if (isPage(value)) {
    const notice =
      value.hasNextPage() ? 'There are more results. Call this tool again for the next page.' : undefined;
    return toTextResult(toText(value.body), mask, notice);
  }
  return value === undefined ?
      { content: [{ type: 'text', text: 'The call succeeded, and the API answered without a body.' }] }
    : toTextResult(toText(value), mask);
}

/** Turns an error of a call into a result. It says what the API answered, and never holds a credential. */
export function toEndpointError(error: unknown, mask: SecretMask): EndpointResult {
  if (error instanceof AnswerLimitError) {
    return { isError: true, content: [{ type: 'text', text: error.message }] };
  }
  const { status, error: body, message } = Object(error) as Record<'status' | 'error' | 'message', unknown>;
  const isAnswer = typeof status === 'number';
  // The SDK's message is the status, then the body.
  const said = String(message ?? error).replace(isAnswer ? `${status} ` : '', '');
  const { content } = toTextResult(isAnswer && body !== undefined ? toText(body) : said, mask);
  const title =
    isAnswer ? `The API answered with status ${status}:` : 'The call failed before the API gave an answer:';
  return { isError: true, content: [{ type: 'text', text: title }, ...content] };
}

/** Quotes a text of the API, up to the limit. */
function toTextResult(text: string, mask: SecretMask, notice?: string): EndpointResult {
  const clean = mask.maskText(text).replace(controlCharacterPattern, '');
  const { texts, isCut } = quoteResults([clean], sandboxLimits.resultCharacters);
  const notices = [
    ...(isCut ?
      [
        `[Cut at ${sandboxLimits.resultCharacters} characters. Ask for less, for example with a limit or a filter.]`,
      ]
    : []),
    ...(notice === undefined ? [] : [`[${notice}]`]),
  ];
  return { content: [...texts, ...notices].map((part) => ({ type: 'text', text: part })) };
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
}

/** Collects the events of a stream, until it ends or reaches a limit. */
async function collectEvents(
  stream: EventStream,
): Promise<{ events: readonly string[]; notice: string | undefined }> {
  const { streamEvents, streamMilliseconds } = endpointLimits;
  const events: string[] = [];
  let length = 0;
  let notice: string | undefined;
  const timer = setTimeout(() => {
    notice = `The stream was left after ${streamMilliseconds / 1000} seconds. There may be more events.`;
    stream.controller.abort();
  }, streamMilliseconds);
  try {
    for await (const event of stream) {
      if (events.length === streamEvents || length > sandboxLimits.resultCharacters) {
        notice = `The stream was left after ${events.length} events. There are more.`;
        break;
      }
      const text = JSON.stringify(event) ?? 'null';
      events.push(text);
      length += text.length;
    }
  } finally {
    clearTimeout(timer);
  }
  return { events, notice };
}

/** Hands on a file: a text as text, an image or a sound as such, and any other as a resource with its bytes. */
async function toFileResult(answer: Response, toolName: string, mask: SecretMask): Promise<EndpointResult> {
  const [givenType = ''] = (answer.headers.get('content-type') ?? '').toLowerCase().split(';', 1);
  const mimeType =
    /^[\w.+-]+\/[\w.+-]+$/.test(givenType.trim()) ? givenType.trim() : 'application/octet-stream';
  const bytes = Buffer.from(await answer.arrayBuffer());
  if (textTypePattern.test(mimeType)) {
    return toTextResult(bytes.toString('utf8'), mask);
  }
  if (bytes.length > endpointLimits.fileBytes) {
    throw new AnswerLimitError(
      `The API answered with a file of ${bytes.length} bytes, and this tool hands on ${endpointLimits.fileBytes} at most.`,
    );
  }
  // One character for each byte, so that a credential in the file is hidden and nothing else changes.
  const data = Buffer.from(mask.maskText(bytes.toString('latin1')), 'latin1').toString('base64');
  const kind = mimeType.split('/', 1)[0];
  return {
    content: [
      kind === 'image' || kind === 'audio' ?
        { type: kind, data, mimeType }
      : { type: 'resource', resource: { uri: `attachment:${toolName}`, mimeType, blob: data } },
    ],
  };
}

function isEventStream(value: unknown): value is EventStream {
  return (
    typeof value === 'object' &&
    value !== null &&
    Symbol.asyncIterator in value &&
    'controller' in value &&
    value.controller instanceof AbortController
  );
}

function isPage(value: unknown): value is Page {
  return (
    typeof value === 'object' &&
    value !== null &&
    'body' in value &&
    'getPaginatedItems' in value &&
    typeof value.getPaginatedItems === 'function'
  );
}
