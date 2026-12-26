import { createHash } from 'node:crypto';

import type { IParameterModel } from '@stainlex/sdk-model';

import { mcpToolNameLimit } from '../constants/mcp-tool-name-limit.constant.js';
import type { IMcpToolInput } from '../interfaces/i-mcp-tool-input.js';
import type { IMcpToolMethod } from '../interfaces/i-mcp-tool-method.js';

/** The names of the server's own tools, `execute` (`code-tool.ts`) and `search_docs` (`docs-search-tool.ts`). */
const serverToolNames = ['execute', 'search_docs'];

/** What no client is sure to take in a name. */
const unsafeCharacterPattern = /[^\w-]+/gu;

/** The place between two words of a camelCase name. */
const wordStartPattern = /(?<=[a-z\d])(?=[A-Z])/gu;

/**
 * Names the endpoint tools of the generated MCP server and their inputs (F31, M9 task 770).
 *
 * @remarks
 * A name that is taken is not refused: the later one ends in a hash of the method's dotted name, so every method has its
 * tool. The names the config sets are given out first, so a derived one never takes them.
 */
export class McpToolNamingService {
  /**
   * Names the tools.
   *
   * @param methods - the methods, in the SDK's order.
   * @returns a name for each, in the same order, all different: the config's `mcp.tool_name`, else the method's name and
   *   its resources' in snake_case, `create_video_assets`.
   */
  nameTools(methods: readonly IMcpToolMethod[]): readonly string[] {
    const taken = new Set(serverToolNames);
    const names = new Map<IMcpToolMethod, string>();
    const configured = methods.filter(({ method }) => method.mcp.toolName !== null);
    const derived = methods.filter(({ method }) => method.mcp.toolName === null);
    for (const toolMethod of [...configured, ...derived]) {
      const { method, resourceNames } = toolMethod;
      const name =
        method.mcp.toolName?.replaceAll(unsafeCharacterPattern, '_') ??
        this.toSnakeCase([method.name, ...resourceNames].join('_'));
      names.set(toolMethod, this.claimName(name, [...resourceNames, method.name].join('.'), taken));
    }
    return methods.map((toolMethod) => names.get(toolMethod) ?? '');
  }

  /**
   * Names the inputs of one tool.
   *
   * @remarks
   * The SDK has the arguments of a method apart from its params fields, and a tool has all of them in one object. Two of
   * one name are told apart as the SDK tells a query field from a body field (`ParamsFieldNamingService`): by where they
   * travel, `path_id` and `body_id`.
   *
   * @param parameters - the method's positional arguments and params fields.
   * @returns each with its name in the tool.
   */
  nameInputs(parameters: readonly IParameterModel[]): readonly IMcpToolInput[] {
    const counts = new Map<string, number>();
    for (const { name } of parameters) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const taken = new Set<string>();
    return parameters.map((parameter) => {
      const { location, name, wireName } = parameter;
      const ownName = counts.get(name) === 1 ? name : `${location}_${name}`;
      const safeName = ownName
        .replaceAll(unsafeCharacterPattern, '_')
        .replaceAll(/(?<=.)_+$/gu, '');
      return { inputName: this.claimName(safeName, `${location}.${wireName}`, taken), parameter };
    });
  }

  /** Takes a name, cut to the limit, or with a hash of what it is for when another has it. */
  private claimName(name: string, subject: string, taken: Set<string>): string {
    const { length } = mcpToolNameLimit;
    let claimed = name.length <= length ? name : this.addHash(name, name);
    for (let attempt = subject; taken.has(claimed); attempt = `${attempt}.`) {
      claimed = this.addHash(name, attempt);
    }
    taken.add(claimed);
    return claimed;
  }

  /** Ends a name in a hash of a text, within the limit. */
  private addHash(name: string, text: string): string {
    const { length, hashLength } = mcpToolNameLimit;
    const hash = createHash('sha256').update(text).digest('hex').slice(0, hashLength);
    return `${name.slice(0, length - hashLength - 1)}_${hash}`;
  }

  private toSnakeCase(name: string): string {
    return name
      .replaceAll(wordStartPattern, '_')
      .replaceAll(/[^A-Za-z\d]+/gu, '_')
      .toLowerCase();
  }
}
