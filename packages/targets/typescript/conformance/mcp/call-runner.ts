import { ErrorKind } from '../src/error-kind';
import type { IJsonObject, JsonValue } from '../src/interfaces/i-json-value';
import type { IModeRun } from '../src/interfaces/i-mode-run';
import type { IScenarioCall } from '../src/interfaces/i-scenario-call';
import { writeCallCode } from './call-code';
import type { IHttpRequestArguments } from './interfaces/i-http-request-arguments';
import type { IMcpDriverManifest } from './interfaces/i-mcp-driver-manifest';
import type { IMcpServerSession } from './interfaces/i-mcp-server-session';
import type { IMcpToolRequest } from './interfaces/i-mcp-tool-request';
import type { IMcpToolResult } from './interfaces/i-mcp-tool-result';

/** The headers every client of the protocol sends with a message. */
const messageHeaders: Readonly<Record<string, string>> = {
  accept: 'application/json, text/event-stream',
  'content-type': 'application/json',
};

/** Reads a text as JSON, or keeps it when it is none. */
function parseText(text: string): JsonValue {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

/** Says that a call failed, in the words of whoever refused it. */
function toErrorRun(className: string, message: string): IModeRun {
  return {
    outcome: {
      error: {
        kind: ErrorKind.client,
        className,
        message,
        status: null,
        requestID: null,
        errorClass: null,
      },
    },
  };
}

/** Turns a tool's answer into the call's outcome, or a fault when a part of it is not text (P1). */
function toToolRun(tool: string, { content, isError = false }: IMcpToolResult): IModeRun {
  const other = content.find(({ text }) => text === undefined);

  if (other !== undefined) {
    return {
      outcome: {},
      fault: `${tool}: the answer has a part the mcp driver cannot report: ${other.type}`,
    };
  }

  const texts = content.map(({ text = '' }) => text);

  if (isError) {
    return toErrorRun('McpToolError', texts.join('\n\n'));
  }

  const [text = '', ...others] = texts;

  return { outcome: { result: others.length === 0 ? parseText(text) : texts.join('\n\n') } };
}

/** Calls one tool. A protocol error, such as a tool the server does not have, is an outcome too. */
async function runToolCall(
  session: IMcpServerSession,
  request: IMcpToolRequest,
): Promise<IModeRun> {
  const client = await session.connect();

  try {
    return toToolRun(request.name, await client.callTool(request));
  } catch (error) {
    return error instanceof Error
      ? toErrorRun(error.name, error.message)
      : toErrorRun('unknown', String(error));
  }
}

/** Lists the tools with what a model and a client see of them. */
async function runToolList(session: IMcpServerSession): Promise<IModeRun> {
  const { tools } = await (await session.connect()).listTools();

  return {
    outcome: {
      result: tools.map(
        ({ name, description = null, annotations = null, inputSchema }): IJsonObject => ({
          name,
          description,
          annotations,
          inputSchema,
        }),
      ),
    },
  };
}

/** Sends one plain HTTP request to the server. */
async function runHttpRequest(session: IMcpServerSession, call: IScenarioCall): Promise<IModeRun> {
  if (session.url === null) {
    return { outcome: {}, fault: 'an mcpHttpRequest call needs the http transport' };
  }

  const [method = '', path = ''] = call.target.split(' ');
  const { headers = {}, body }: IHttpRequestArguments = call.args ?? {};
  const response = await fetch(new URL(path, session.url), {
    method,
    headers: { ...(body === undefined ? {} : messageHeaders), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answerHeaders: Record<string, string> = {};

  response.headers.forEach((value, name) => {
    answerHeaders[name] = value;
  });

  return {
    outcome: {
      result: parseText(await response.text()),
      response: { status: response.status, headers: answerHeaders },
    },
  };
}

/** Whether an argument is a file, which JSON sent to a tool cannot carry. The loader refuses one deeper in a value. */
function hasFileArgument(args: IJsonObject): boolean {
  return Object.values(args).some(
    (value) => typeof value === 'object' && value !== null && '$file' in value,
  );
}

/** Says what a call asks for that no mode of this driver can send; `null` when there is nothing. */
function findUnsendable({ args = {}, requestOptions }: IScenarioCall): string | null {
  if (requestOptions !== undefined) {
    return 'request options';
  }

  return hasFileArgument(args) ? 'file arguments' : null;
}

/** Runs an SDK call as code of the code tool. */
function runCodeCall(
  session: IMcpServerSession,
  { codeToolName, methods }: IMcpDriverManifest,
  { args, target }: IScenarioCall,
): Promise<IModeRun> {
  const method = methods.find(({ neutral }) => neutral === target);

  return method === undefined
    ? Promise.resolve({ outcome: { missing: true } })
    : runToolCall(session, {
        name: codeToolName,
        arguments: { code: writeCallCode(method, args) },
      });
}

/**
 * Runs one scenario call against the running server.
 *
 * @param session - the server.
 * @param manifest - what the driver knows of it.
 * @param call - the call: an SDK method in `await` mode, which becomes one call of the code tool, or one of the
 *   `mcp…` modes.
 * @returns its outcome, and a fault for what this driver cannot do: it is never skipped (P1).
 */
export async function runCall(
  session: IMcpServerSession,
  manifest: IMcpDriverManifest,
  call: IScenarioCall,
): Promise<IModeRun> {
  const unsendable = findUnsendable(call);

  if (unsendable !== null) {
    return { outcome: {}, fault: `${call.target}: the mcp driver passes no ${unsendable}` };
  }

  switch (call.mode) {
    case 'await':
      return runCodeCall(session, manifest, call);
    case 'mcpListTools':
      return runToolList(session);
    case 'mcpCallTool':
      return runToolCall(session, { name: call.target, arguments: call.args ?? {} });
    case 'mcpHttpRequest':
      return runHttpRequest(session, call);
    default:
      return { outcome: {}, fault: `${call.target}: the mcp driver has no mode '${call.mode}'` };
  }
}
