import type { JsonValue } from '@stainlex/config';

import { TemplateTokenKind } from '../enums/template-token-kind.enum.js';
import type { IResolvedJson } from '../interfaces/i-resolved-json.js';
import type { IResolvedText } from '../interfaces/i-resolved-text.js';
import type { ITemplateToken } from '../interfaces/i-template-token.js';
import type { IVariableScope } from '../interfaces/i-variable-scope.js';
import { TemplateParserService } from './template-parser.service.js';

/** Prefix that marks an environment read in `IResolvedText.unresolvedNames`. */
const environmentPrefix = 'env.';

/**
 * Replaces `{{name}}` and `{{env.NAME}}` in a text or a JSON value from a variable scope (appendix A.2).
 *
 * @remarks
 * Precedence for `{{name}}`: extracted, then check `variables`, then environment `variables`, then built-ins.
 * `{{env.NAME}}` reads `environment` only, where an empty value counts as none. A name nothing holds is reported and left as written, never `""`.
 * The value of a check or environment variable may itself hold `{{env.NAME}}` (the Runscope importer writes secrets so):
 * those are resolved one level, and the value read is never templated again. An extracted value comes from a response,
 * so nothing in it is resolved.
 */
export class TemplateResolverService {
  constructor(private readonly parser: TemplateParserService = new TemplateParserService()) {}

  /**
   * Resolves one text.
   *
   * @param text - the text as written.
   * @param scope - the sources to read.
   * @returns the resolved text and the names no source held.
   */
  resolve(text: string, scope: IVariableScope): IResolvedText {
    const unresolvedNames: string[] = [];
    const resolved = this.parser
      .parse(text)
      .map((token) => this.resolveToken(token, scope, unresolvedNames));
    return { text: resolved.join(''), unresolvedNames };
  }

  /**
   * Resolves every string value in a JSON value; object keys and non-string values stay as they are.
   *
   * @param value - the JSON value as written.
   * @param scope - the sources to read.
   * @returns the resolved value and the names no source held, each once, in order of first appearance.
   */
  resolveJson(value: JsonValue, scope: IVariableScope): IResolvedJson {
    const unresolvedNames: string[] = [];
    const resolved = this.resolveJsonValue(value, scope, unresolvedNames);
    return { value: resolved, unresolvedNames: [...new Set(unresolvedNames)] };
  }

  /** Resolves one JSON value, collecting unresolved names into `unresolvedNames`. */
  private resolveJsonValue(
    value: JsonValue,
    scope: IVariableScope,
    unresolvedNames: string[],
  ): JsonValue {
    if (typeof value === 'string') {
      const resolved = this.resolve(value, scope);
      unresolvedNames.push(...resolved.unresolvedNames);
      return resolved.text;
    }
    if (Array.isArray(value)) {
      return value.map((item: JsonValue) => this.resolveJsonValue(item, scope, unresolvedNames));
    }
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          this.resolveJsonValue(item, scope, unresolvedNames),
        ]),
      );
    }
    return value;
  }

  /** The text one token stands for; an unresolved name is recorded and the token kept as written. */
  private resolveToken(
    token: ITemplateToken,
    scope: IVariableScope,
    unresolvedNames: string[],
  ): string {
    if (token.kind === TemplateTokenKind.literal) {
      return token.text;
    }
    const isEnvironmentRead = token.kind === TemplateTokenKind.environment;
    const found = isEnvironmentRead
      ? this.ownNotEmpty(scope.environment, token.text)
      : this.findVariable(token.text, scope, unresolvedNames);
    if (found !== undefined) {
      return found;
    }
    const prefix = isEnvironmentRead ? environmentPrefix : '';
    unresolvedNames.push(`${prefix}${token.text}`);
    return `{{${prefix}${token.text}}}`;
  }

  /**
   * The value of a variable by precedence, or `undefined` when no source holds it; the `{{env.NAME}}` reads of a check
   * or environment variable are resolved.
   */
  private findVariable(
    name: string,
    scope: IVariableScope,
    unresolvedNames: string[],
  ): string | undefined {
    const extracted = this.own(scope.extracted, name);
    if (extracted !== undefined) {
      return extracted;
    }
    const written =
      this.own(scope.checkVariables, name) ?? this.own(scope.environmentVariables, name);
    return written === undefined
      ? this.own(scope.builtIns, name)
      : this.resolveEnvironmentReads(written, scope, unresolvedNames);
  }

  /** A text with only its `{{env.NAME}}` reads resolved; a `{{name}}` in it stays as written. */
  private resolveEnvironmentReads(
    text: string,
    scope: IVariableScope,
    unresolvedNames: string[],
  ): string {
    return this.parser
      .parse(text)
      .map((token) =>
        token.kind === TemplateTokenKind.variable
          ? `{{${token.text}}}`
          : this.resolveToken(token, scope, unresolvedNames),
      )
      .join('');
  }

  /** An own property that is not empty: a CI system passes a secret it does not have as an empty text. */
  private ownNotEmpty(source: Readonly<Record<string, string>>, name: string): string | undefined {
    const value = this.own(source, name);
    return value === '' ? undefined : value;
  }

  /** An own property of a source; inherited names such as `constructor` never resolve. */
  private own(source: Readonly<Record<string, string>>, name: string): string | undefined {
    return Object.hasOwn(source, name) ? source[name] : undefined;
  }
}
