import type { KeyPathService } from '@stainlex/config';

import { operationSlots } from '../constants/annotation-config-targets.constant.js';
import { AnnotationConfigKeyUndocumentedException } from '../exceptions/annotation-config-key-undocumented.exception.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';

/** The separator of a declared key path, and the first character of a slot segment. */
const keySeparator = '.';
const slotPrefix = '$';
/** The one-name wildcard of a key-ownership pattern, which a slot segment stands for. */
const patternWildcard = '*';
/** Where a method setting lands, before its own key: `resources.<r>.methods.<m>`. */
const methodPatternTokens: readonly string[] = ['resources', '*', 'methods', '*'];

/**
 * Checks an annotation rule's declared `configKeys` (1507 port) against the documented targets
 * before any spec is read, and each fragment the rule returns against its declaration (M19 design
 * §4.2, review I5), for `SpecAnnotationConversionService`.
 *
 * @remarks
 * - A declared key is dot-separated from the root. A root slot (`$resource`, `$method_name`,
 *   `$method.<setting>`, `operationSlots`) names what the engine joins into the method key; a
 *   `$` segment anywhere else is a name the spec fills, matched like the key-ownership `*`.
 * - Declaration check: a root `$resource` or `$method_name` stands alone; `$method.<setting>` must
 *   be a documented method setting among the targets; any other key, its `$` segments read as `*`,
 *   must equal a target. So a rule that would invent a key fails at the start of `convert`, before
 *   the walk and whatever the spec holds, not only when its extension happens to occur.
 * - Return check: a fragment must fall on or under one declared key (a root slot literally, a later
 *   `$` segment matching any name). Both failures throw `AnnotationConfigKeyUndocumentedException`
 *   (exit `3`): a rule table is stainlex's code.
 */
export class AnnotationRuleKeyService {
  /**
   * @param keyPathService - matches a declared key against the target patterns.
   * @param configTargets - the key patterns a rule may write (`annotationConfigTargets`).
   */
  public constructor(
    private readonly keyPathService: KeyPathService,
    private readonly configTargets: readonly string[],
  ) {}

  /**
   * Checks every rule's declared keys.
   *
   * @param rules - the source's rule table.
   * @throws AnnotationConfigKeyUndocumentedException naming the first rule and key that is not a
   *   documented target.
   */
  public assertDeclaredKeysDocumented(rules: readonly IAnnotationRule[]): void {
    for (const rule of rules) {
      for (const configKey of rule.configKeys) {
        if (!this.isDocumentedDeclaration(configKey.split(keySeparator))) {
          throw new AnnotationConfigKeyUndocumentedException(
            configKey,
            `The annotation rule for ${rule.extensionName}`,
          );
        }
      }
    }
  }

  /**
   * Checks a fragment falls under one of its rule's declared keys.
   *
   * @param rule - the rule that returned it.
   * @param fragment - the fragment.
   * @param pointer - the annotated node, for the message.
   * @throws AnnotationConfigKeyUndocumentedException when it falls under none.
   */
  public assertWithinDeclaredKeys(
    rule: IAnnotationRule,
    fragment: IConfigFragment,
    pointer: string,
  ): void {
    const isDeclared = rule.configKeys.some((configKey) =>
      this.isUnder(fragment.keyPath, configKey.split(keySeparator)),
    );
    if (!isDeclared) {
      throw new AnnotationConfigKeyUndocumentedException(
        this.keyPathService.format(fragment.keyPath),
        `The annotation rule for ${rule.extensionName} at ${pointer === '' ? '/' : pointer}, outside its declared configKeys,`,
      );
    }
  }

  /** Whether a declared key is a root slot the engine joins, or a documented target. */
  private isDocumentedDeclaration(tokens: readonly string[]): boolean {
    const [first, setting] = tokens;
    if (first === operationSlots.resource || first === operationSlots.methodName) {
      return tokens.length === 1;
    }
    if (first === operationSlots.method) {
      return (
        tokens.length === 2 &&
        setting !== undefined &&
        this.isTarget([...methodPatternTokens, setting])
      );
    }
    if (first?.startsWith(slotPrefix) === true) {
      return false;
    }
    return this.isTarget(
      tokens.map((token) => (token.startsWith(slotPrefix) ? patternWildcard : token)),
    );
  }

  /** Whether key tokens, `*` standing for any name, equal one target pattern. */
  private isTarget(tokens: readonly string[]): boolean {
    return this.configTargets.some((target) => this.keyPathService.matches(target, tokens));
  }

  /** Whether a key path is the declared key or lies below it; a later `$` segment matches any name. */
  private isUnder(keyPath: readonly string[], declared: readonly string[]): boolean {
    return (
      keyPath.length >= declared.length &&
      declared.every(
        (token, index) => token === keyPath[index] || (index > 0 && token.startsWith(slotPrefix)),
      )
    );
  }
}
