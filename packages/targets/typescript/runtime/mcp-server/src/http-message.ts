import { httpLimits } from './http-limits';
import { errorCodes, HttpRefusal } from './http-refusal';
import { applyQueryOptions, type ToolSelection } from './tool-selection';

/**
 * Applies the query of a request, which can only take tools away.
 *
 * @throws HttpRefusal when the query cannot be read, or leaves no tool.
 */
export function selectTools<Options extends ToolSelection>(
  options: Options,
  query: URLSearchParams,
): Options {
  let selected: Options;
  try {
    selected = applyQueryOptions(options, query);
  } catch (error) {
    throw new HttpRefusal(400, error instanceof Error ? error.message : 'The query cannot be read.');
  }
  if (selected.tools.length === 0) {
    throw new HttpRefusal(400, 'The query leaves no tool of this server. Change tools or no_tools.');
  }
  return selected;
}

/**
 * Reads the one JSON-RPC message in the body of a request.
 *
 * @throws HttpRefusal when the body is anything else.
 */
export function parseMessage(text: string): object {
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    throw new HttpRefusal(400, 'The body is not JSON.', errorCodes.notJson);
  }
  if (typeof message !== 'object' || message === null || Array.isArray(message)) {
    // The protocol has no lists of messages since 2025-06-18, and with one, a request could start any number of runs.
    throw new HttpRefusal(400, 'The body must be one JSON-RPC message.', errorCodes.notARequest);
  }
  return message;
}

/** Creates the refusal of a body that is too long. */
export function createSizeRefusal(): HttpRefusal {
  return new HttpRefusal(413, `The body may have ${httpLimits.bodyBytes / 1024 / 1024} MB at most.`);
}
