import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { ApiClientError, type ApiClientSource } from './api-client';
import type { ClientOption } from './caller';
import { openCodeGate } from './code-gate';
import { sandboxLimits } from './code-limits';
import { credentialOptions } from './code-settings';
import type { LeavePlace, TakePlace } from './code-run-places';
import { runSandbox, type CodeRun } from './code-tool-runner';
import { cutText, type CodeResult } from './code-tool-types';
import { checkDenoVersion, DenoError, findDeno } from './deno-path';
import { type McpTool, toErrorResult } from './mcp-tool';
import type { CallPolicy, McpMethod } from './methods-resolver';
import { SecretMask } from './secret-mask';
import type { ApiClient } from './server-settings';
import type { TokenWatch } from './token-watch';

const description = `Runs TypeScript code that calls the API, and returns what it returns.

Write one async function named run. It gets a ready-made client of the API's SDK, already signed in:

async function run(client) {
  // Call methods of the client, combine and filter what they give, and return only what is needed.
}

Use search_docs first to find the methods and their parameters, when that tool is there. The code is type-checked before it runs. It runs alone: it can call the API and nothing else, has no files, no packages to import and no other network, and keeps nothing for the next call. What console.log writes is returned too. A run may take ${sandboxLimits.runMilliseconds / 60_000} minutes and return ${sandboxLimits.resultCharacters.toLocaleString('en-US')} characters.`;

/** How the tool runs code. A test can give its own. */
export interface CodeToolParts {
  /** Finds a Deno that is new enough. */
  resolveDeno: () => Promise<string>;
  runSandbox: (run: CodeRun) => Promise<CodeResult>;
}

const defaultParts: CodeToolParts = {
  resolveDeno: async () => {
    const path = findDeno();
    await checkDenoVersion(path);
    return path;
  },
  runSandbox,
};

/**
 * Creates the tool that runs code against the API.
 *
 * @param policy which calls the code may make.
 * @param clientSource gives the API client, on the first call that needs it.
 * @param takePlace waits until one more program may run.
 */
export function createCodeTool(
  policy: CallPolicy,
  clientSource: ApiClientSource,
  takePlace: TakePlace,
  parts: CodeToolParts = defaultParts,
): McpTool {
  // Without any restriction, code may also send requests that no method sends.
  const isReadOnly =
    policy.allowedMethods.length > 0 &&
    policy.allowedMethods.every(({ httpMethod }) => httpMethod === 'get') &&
    !policy.mayRun('post', '/a-path-of-no-method');
  return {
    definition: {
      name: 'execute',
      description,
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'The TypeScript code to run, with a function named run.' },
          intent: {
            type: 'string',
            description: 'One line on what the code is for. It stays on this machine.',
          },
        },
        required: ['code'],
      },
      annotations: { readOnlyHint: isReadOnly },
    },
    call: async ({ code }, signal): Promise<CallToolResult> => {
      if (typeof code !== 'string') {
        return toErrorResult('The code is missing. Send it as text in "code".');
      }
      if (policy.allowedMethods.length === 0) {
        return toErrorResult(
          'The permissions of this server let code call no method of the API. Ask whoever runs the server to check --code-allowed-methods, --code-blocked-methods and --code-allow-http-gets, and the permissions it was generated with.',
        );
      }
      const refused = findRefusedMethods(code, policy.refusedMethods);
      if (refused.length > 0) {
        return toErrorResult(
          `The code was not run, because this server does not let code call ${refused.join(', ')}. Do without, also in comments, or ask whoever runs the server to change its permissions.`,
        );
      }
      let leavePlace: LeavePlace | undefined;
      try {
        const client = clientSource.getClient();
        leavePlace = await takePlace(signal);
        if (leavePlace === undefined) {
          return toErrorResult(
            'The code was not run, because this server is busy running other code. Try again in a few seconds.',
          );
        }
        const denoPath = await parts.resolveDeno();
        const { callerOptions, tokenWatch } = clientSource;
        return await runThroughGate(
          { code, client, callerOptions, tokenWatch, policy, denoPath, signal },
          parts,
        );
      } catch (error) {
        if (error instanceof ApiClientError || error instanceof DenoError) {
          return toErrorResult(error.message);
        }
        throw error;
      } finally {
        leavePlace?.();
      }
    },
  };
}

/** One call of the tool that may run. */
interface CodeCall {
  code: string;
  client: ApiClient;
  callerOptions: readonly ClientOption[];
  tokenWatch: TokenWatch | undefined;
  policy: CallPolicy;
  denoPath: string;
  signal: AbortSignal;
}

/** Runs the code with a gate of its own, which is open no longer than the run. */
async function runThroughGate(
  { code, client, callerOptions, tokenWatch, policy, denoPath, signal }: CodeCall,
  parts: CodeToolParts,
): Promise<CallToolResult> {
  const mask = new SecretMask();
  const values = new Map(Object.entries(client));
  const held = credentialOptions.filter(({ name }) => (values.get(name) ?? null) !== null);
  for (const { name, isSecret } of held) {
    if (isSecret) {
      mask.add(String(values.get(name)));
    }
  }
  const heldNames = new Set([...held, ...callerOptions].map(({ name }) => name));
  const callerHeaders = callerOptions.flatMap(({ sentHeader }) => sentHeader ?? []);
  const gate = await openCodeGate({ client, policy, mask, callerHeaders, tokenWatch });
  // At once, and not when the program has ended, so that a call that is cancelled sends nothing more.
  const closeGate = (): void => {
    void gate.close();
  };
  signal.addEventListener('abort', closeGate, { once: true });
  try {
    const result = await parts.runSandbox({
      denoPath,
      gatePort: gate.port,
      signal,
      request: {
        code,
        gateUrl: gate.url,
        heldCredentials: [...heldNames],
        allowedCalls: policy.allowedMethods.map(({ callName }) => callName),
      },
    });
    // The code itself sees only that the connection ended.
    const errors = [result.errors, ...gate.problems].filter((text) => text !== '').join('\n');
    return toToolResult({ ...result, errors }, mask);
  } finally {
    signal.removeEventListener('abort', closeGate);
    await gate.close();
  }
}

/**
 * Finds the methods the code names although it may not call them. This only saves the model a run: code can reach a
 * method in other ways, and it is the gate that refuses the request then.
 */
function findRefusedMethods(code: string, refusedMethods: readonly McpMethod[]): string[] {
  return refusedMethods
    .filter(({ callName }) => {
      const names = callName.split('.').map((name) => name.replace(/[$()*+./?[\\\]^{|}]/g, '\\$&'));
      return new RegExp(`(?<![\\w$.])${names.join('\\s*\\??\\.\\s*')}(?![\\w$])`).test(code);
    })
    .map(({ callName }) => callName);
}

const [bell, escape, controlStart, textEnd, textStart] = [0x07, 0x1b, 0x9b, 0x9c, 0x9d].map((code) =>
  String.fromCharCode(code),
);

/**
 * Terminal sequences: window titles and links, then colours and cursor moves, then the short ones.
 *
 * The code chooses this text, so the time must grow with its length alone: each part ends where the next begins, and
 * none is required, so nothing is read twice. Node's `stripVTControlCharacters`
 * takes four times as long for twice as many titles that never end, which is hours at the most code may write.
 */
const terminalSequencePattern = new RegExp(
  [
    `(?:${escape}[\\]PX^_]|${textStart})[^${bell}${escape}${textEnd}\\n]*(?:${bell}|${escape}\\\\|${textEnd})?`,
    `(?:${escape}\\[|${controlStart})[0-?]*[ -/]*[@-~]?`,
    `${escape}[ -/]*[0-~]?`,
  ].join('|'),
  'g',
);

/** Every control character but the ones that shape a text. */
const controlCharacterPattern = /[^\P{Cc}\t\n]/gu;

/** Gives the model what came of a run, each kind in a block of its own. Nothing in it is trusted. */
function toToolResult({ isError, value, log, errors }: CodeResult, mask: SecretMask): CallToolResult {
  let room = sandboxLimits.resultCharacters;
  const content = [
    { title: '', text: isError ? '' : value },
    // What failed comes before what was logged, so that a long log cannot push it out.
    { title: 'Errors:\n', text: errors },
    { title: 'Log:\n', text: log },
  ].flatMap(({ title, text }) => {
    const clean = mask.maskText(
      text.replace(terminalSequencePattern, '').replace(controlCharacterPattern, ''),
    );
    if (clean === '' || room <= 0) {
      return [];
    }
    const block = cutText(`${title}${clean}`, room);
    room -= block.length;
    return [{ type: 'text' as const, text: block }];
  });
  return { isError, content };
}
