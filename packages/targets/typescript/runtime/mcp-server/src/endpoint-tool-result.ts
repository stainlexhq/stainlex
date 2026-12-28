import { sandboxLimits } from './code-limits.js';
import { quoteResults } from './docs-markdown.js';
import { endpointLimits } from './endpoint-limits.js';
import { CallProblem } from './endpoint-request-guard.js';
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

/** What is known of the request of a call that has no result. */
interface Sending {
  /** Whether the API may have got it. */
  isSent: boolean;
  /** Whether it may change something. */
  isWrite: boolean;
  /** What the user can do when the client could not send it. */
  unsentAdvice?: string | undefined;
}

/** What a model must know before it repeats a call. */
const sentNotice = 'The request was sent and may have been carried out; check before you try again.';
const unsentNotice = 'The request was not sent.';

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
    const { events, notice, failure } = await collectEvents(value);
    const { content } = toTextResult(`[${events.join(',\n')}]`, mask, notice);
    return { content: [...content, ...(failure === undefined ? [] : describeFailure(failure, mask))] };
  }
  if (isPage(value)) {
    const notice =
      value.hasNextPage() ?
        'There are more results. For the next page, call this tool again with the next cursor or page number.'
      : undefined;
    return toTextResult(toText(value.body), mask, notice);
  }
  return value === undefined ?
      { content: [{ type: 'text', text: 'The call succeeded, and the API answered without a body.' }] }
    : toTextResult(toText(value), mask);
}

/**
 * Turns an error of a call into a result. It says what the API answered, or else whether the request was sent, and never
 * holds a credential.
 */
export function toEndpointError(
  error: unknown,
  mask: SecretMask,
  { isSent, isWrite, unsentAdvice }: Sending,
): EndpointResult {
  const reason = describeFailure(error, mask);
  if (error instanceof CallProblem) {
    const notices =
      !isSent ? [unsentNotice]
      : isWrite ? [sentNotice]
      : [];
    return { isError: true, content: [{ type: 'text', text: [error.message, ...notices].join(' ') }] };
  }
  const status = readStatus(error);
  const title =
    status !== undefined ? `The API answered with status ${status}:`
    : isSent ? sentNotice
    : unsentNotice;
  const advice: EndpointContent[] =
    status !== undefined || isSent || unsentAdvice === undefined ?
      []
    : [{ type: 'text', text: unsentAdvice }];
  return { isError: true, content: [{ type: 'text', text: title }, ...reason, ...advice] };
}

/** Gives the status the API answered with, when an error is such an answer. */
function readStatus(error: unknown): number | undefined {
  const { status } = Object(error) as { status?: unknown };
  return typeof status === 'number' ? status : undefined;
}

/** Says what went wrong: the server's own words as they are, and any other quoted, as the API may have written them. */
function describeFailure(error: unknown, mask: SecretMask): EndpointContent[] {
  if (error instanceof CallProblem) {
    return [{ type: 'text', text: error.message }];
  }
  const { error: body, message } = Object(error) as Record<'error' | 'message', unknown>;
  const status = readStatus(error);
  // The SDK's message is the status, then the body.
  const said = String(message ?? error).replace(status === undefined ? '' : `${status} `, '');
  return toTextResult(status !== undefined && body !== undefined ? toText(body) : said, mask).content;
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

/** What came of a stream. */
interface CollectedEvents {
  events: readonly string[];
  notice?: string | undefined;
  /** Why the stream broke, if it did. */
  failure?: unknown;
}

/**
 * Collects the events of a stream, until it ends, breaks or reaches a limit.
 *
 * @throws what broke the stream, when no event came before it.
 */
async function collectEvents(stream: EventStream): Promise<CollectedEvents> {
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
  } catch (failure) {
    if (notice === undefined) {
      if (events.length === 0) {
        throw failure;
      }
      notice = 'The stream broke before its end, so these events are incomplete. The reason follows.';
      return { events, notice, failure };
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
    throw new CallProblem(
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
