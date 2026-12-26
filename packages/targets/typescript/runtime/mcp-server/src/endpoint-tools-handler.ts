import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv-provider.js';

import { ApiClientError, type ApiClientSource } from './api-client';
import { requestLimitSeconds, runLimitSeconds } from './code-limits';
import type { LeavePlace, TakePlace } from './code-run-places';
import { credentialHeaders, credentialOptions, credentialQueryNames } from './code-settings';
import { ArgumentError, toCallArguments } from './endpoint-arguments';
import { endpointLimits } from './endpoint-limits';
import { CallProblem, guardClient, type RequestGuard, type SendingClient } from './endpoint-request-guard';
import { toEndpointError, toEndpointResult } from './endpoint-tool-result';
import { completeSchemas, type EndpointTool, type EndpointToolFile } from './endpoint-tools';
import { type McpTool, toErrorResult } from './mcp-tool';
import { mcpMethods } from './methods';
import { type CallPolicy, isCallable } from './methods-resolver';
import { SecretMask } from './secret-mask';

/** Where the build puts the list of tools; `tsc` does not copy it to `dist`. */
const toolFile = join(__dirname, '..', 'src', 'endpoint-tools.json');

const methodsByName = new Map(mcpMethods.map((method) => [method.name, method]));

/** What a tool was called with. */
type ToolInput = Record<string, unknown>;

/** Checks an input, and gives the reason when it does not fit. */
type InputCheck = (input: ToolInput) => string | undefined;

/** The checks made so far. Each is made at the first call of its tool and serves every connection. */
const checks = new WeakMap<EndpointTool, InputCheck>();

/** Reads the tools, one for each method the server was generated with. */
export async function loadEndpointTools(): Promise<readonly EndpointTool[]> {
  return completeSchemas(JSON.parse(await readFile(toolFile, 'utf8')) as EndpointToolFile);
}

/** Keeps the tools whose method the policy can let run. */
export function selectRunnableTools(
  tools: readonly EndpointTool[],
  policy: CallPolicy,
): readonly EndpointTool[] {
  const allowed = new Set(policy.allowedMethods);
  return tools.filter((tool) => {
    const method = methodsByName.get(tool.method);
    return method !== undefined && allowed.has(method) && isCallable(policy, method);
  });
}

/** The API client of one connection, whose every request the policy judges. */
interface GuardedClient {
  client: object;
  mask: SecretMask;
  guard: RequestGuard;
}

/**
 * Creates the tools of one connection.
 *
 * @param policy judges every request, as it is sent. It is the one the code tool of the connection has.
 * @param clientSource gives the API client, on the first call that needs it.
 * @param takePlace waits until one more call may run.
 */
export function createEndpointTools(
  tools: readonly EndpointTool[],
  policy: CallPolicy,
  clientSource: ApiClientSource,
  takePlace: TakePlace,
): McpTool[] {
  let guarded: GuardedClient | undefined;
  const getClient = (): GuardedClient => (guarded ??= createGuardedClient(policy, clientSource));
  return tools.map((tool) => ({
    definition: {
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: tool.annotations,
    },
    call: (input, signal) => callTool(tool, input, signal, { getClient, takePlace }),
  }));
}

function createGuardedClient(policy: CallPolicy, clientSource: ApiClientSource): GuardedClient {
  const client = clientSource.getClient();
  // As for submitted code. A method that was generated with a limit of its own keeps that.
  client.timeout = requestLimitSeconds * 1000;
  const mask = new SecretMask();
  const values = new Map<string, unknown>(Object.entries(client));
  for (const { name } of credentialOptions.filter(({ isSecret }) => isSecret)) {
    const value = values.get(name);
    if (typeof value === 'string') {
      mask.add(value);
    }
  }
  const guard = guardClient(client as unknown as SendingClient, {
    policy,
    mask,
    credentialHeaders,
    credentialQueryNames,
  });
  return { client, mask, guard };
}

/** What the calls of one connection share. */
interface CallParts {
  getClient: () => GuardedClient;
  takePlace: TakePlace;
}

/** Calls the method of a tool, once its input is known to fit and there is a place for it. */
async function callTool(
  tool: EndpointTool,
  input: ToolInput,
  signal: AbortSignal,
  { getClient, takePlace }: CallParts,
): Promise<CallToolResult> {
  const problem = checkInput(tool, input);
  if (problem !== undefined) {
    return toErrorResult(
      `The arguments do not fit this tool, so nothing was sent: ${problem.slice(0, endpointLimits.problemCharacters)}`,
    );
  }
  let leavePlace: LeavePlace | undefined;
  try {
    const callArguments = toCallArguments(tool, input);
    const guarded = getClient();
    leavePlace = await takePlace(signal);
    if (leavePlace === undefined) {
      return toErrorResult(
        'The request was not sent, because this server is busy with other calls. Try again in a few seconds.',
      );
    }
    return await callMethod(tool, callArguments, signal, guarded);
  } catch (error) {
    if (error instanceof ApiClientError || error instanceof ArgumentError) {
      return toErrorResult(error.message);
    }
    throw error;
  } finally {
    leavePlace?.();
  }
}

async function callMethod(
  tool: EndpointTool,
  callArguments: readonly unknown[],
  signal: AbortSignal,
  { client, mask, guard }: GuardedClient,
): Promise<CallToolResult> {
  const timeout = AbortSignal.timeout(runLimitSeconds * 1000);
  const options = { signal: AbortSignal.any([signal, timeout]) };
  try {
    const value = await invoke(client, tool.method, [...callArguments, options]);
    return await toEndpointResult(value, tool.name, mask);
  } catch (error) {
    const stop =
      timeout.aborted ?
        new CallProblem(`The call took more than ${runLimitSeconds / 60} minutes, so it was stopped.`)
      : undefined;
    return toEndpointError(guard.findCause(error) ?? stop ?? error, mask, {
      isSent: guard.isSent(options.signal),
      isWrite: tool.operation === 'write',
    });
  }
}

/** Calls a method of the client by its dotted name, which comes from the server's own list. */
function invoke(client: object, method: string, callArguments: readonly unknown[]): unknown {
  const names = method.split('.');
  const name = names.pop() ?? '';
  const owner = names.reduce<object>((parent, property) => Reflect.get(parent, property) as object, client);
  return (Reflect.get(owner, name) as (...values: unknown[]) => unknown).apply(owner, [...callArguments]);
}

/** Checks an input against the schema the client was shown. */
function checkInput(tool: EndpointTool, input: ToolInput): string | undefined {
  const check = checks.get(tool) ?? createCheck(tool);
  checks.set(tool, check);
  return check(input);
}

function createCheck({ inputSchema }: EndpointTool): InputCheck {
  const validate = new AjvJsonSchemaValidator().getValidator(inputSchema);
  const known = new Set(Object.keys(inputSchema['properties'] ?? {}));
  const isClosed = inputSchema['additionalProperties'] === false;
  return (input) => {
    const { valid, errorMessage } = validate(input);
    if (valid) {
      return undefined;
    }
    // The validator does not say which names are not known.
    const unknown = isClosed ? Object.keys(input).filter((name) => !known.has(name)) : [];
    return `${errorMessage}${unknown.length > 0 ? `. Not known: ${unknown.join(', ')}` : ''}`;
  };
}
