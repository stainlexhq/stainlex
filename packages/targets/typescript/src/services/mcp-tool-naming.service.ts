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
 * A name that is taken is not refused: the tool's name ends in a hash of the method's dotted name, so every method has its
 * tool. When two methods want one name, both have the hash. A name then never moves to another method when the API grows,
 * and clients remember by name what a person approved. The names the config sets are given out first, so a derived one
 * never takes them.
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
    const isConfigured = ({ method }: IMcpToolMethod): boolean =>
      (method.mcp.toolName ?? '') !== '';
    const configured = methods.filter(isConfigured);
    const derived = methods.filter((toolMethod) => !isConfigured(toolMethod));
    for (const group of [configured, derived]) {
      const wanted = group.map((toolMethod) => this.toWantedName(toolMethod));
      const counts = this.countNames(wanted);
      group.forEach((toolMethod, index) => {
        const { method, resourceNames } = toolMethod;
        const name = wanted[index] ?? '';
        const subject = [...resourceNames, method.name].join('.');
        names.set(toolMethod, this.claimName(name, subject, taken, counts.get(name) !== 1));
      });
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
    const counts = this.countNames(parameters.map(({ name }) => name));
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

  /** Gives the name a tool would have if it were alone: the config's, in safe characters, or the derived one. */
  private toWantedName({ method, resourceNames }: IMcpToolMethod): string {
    const { name, mcp } = method;
    return (mcp.toolName ?? '') === ''
      ? this.toSnakeCase([name, ...resourceNames].join('_'))
      : (mcp.toolName ?? '').replaceAll(unsafeCharacterPattern, '_');
  }

  private countNames(names: readonly string[]): ReadonlyMap<string, number> {
    const counts = new Map<string, number>();
    for (const name of names) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return counts;
  }

  /** Takes a name, cut to the limit, or with a hash of what it is for when another has it or wants it. */
  private claimName(name: string, subject: string, taken: Set<string>, isShared = false): string {
    const { length } = mcpToolNameLimit;
    const alone = name.length <= length ? name : this.addHash(name, name);
    let claimed = isShared ? this.addHash(name, subject) : alone;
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
