import {
  type IJsonObject,
  type IMethodConfig,
  isJsonObject,
  type JsonValue,
  type KeyOwnershipRegistryService,
} from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  boundMethodKeys,
  methodExtensionKeyRules,
} from '../constants/method-extension-key-rules.constant.js';
import type { IMethodExtensionValue } from '../interfaces/i-method-extension-value.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';
import type { SchemaDiagnosticService } from './schema-diagnostic.service.js';
import type { TargetAttributeService } from './target-attribute.service.js';

/** A config key path under which any method key can be looked up in the key-ownership registry. */
const methodKeyPathPrefix = 'resources.resource.methods.method.';

/**
 * Reads the value of one `x-stainless-method` (F6, F8): `"<resource>.<method>"`, or a mapping of
 * `path` and method keys, as `ModelExtensionService` reads `x-stainless-model`.
 *
 * @remarks
 * - A value that is neither a string nor a mapping, a mapping without a string `path`, and a key of
 *   the wrong shape are `Method/XStainlessInvalidSyntax` (Warning): the operation is not bound.
 * - `endpoint`, `to` and a `type` other than `http` are `Method/XStainlessInvalid` (Error): the
 *   annotation binds the operation it sits on as an `http` method (UNCONFIRMED, D38).
 * - Any other method key is reported as the config would report it (`reportUnreadKeys`, once the
 *   annotation is known to bind): `Config/NotYetHonoured` (Error) for a documented key the SDK model
 *   does not read, `Config/UndocumentedKey` (Warning) for one nothing documents. The binding goes
 *   ahead without it.
 */
export class MethodExtensionService {
  /**
   * @param schemaDiagnosticService - raises the findings located in the spec, once per pointer.
   * @param keyOwnershipRegistryService - says which feature owns a method key the SDK model does not
   *   read.
   * @param targetAttributeService - reads the checked mapping's text, list and deprecation values.
   */
  constructor(
    private readonly schemaDiagnosticService: SchemaDiagnosticService,
    private readonly keyOwnershipRegistryService: KeyOwnershipRegistryService,
    private readonly targetAttributeService: TargetAttributeService,
  ) {}

  /**
   * Reads one `x-stainless-method` value, reporting what is wrong with it.
   *
   * @param extension - the value, untrusted.
   * @param jsonPointer - the extension's pointer, where its findings are located.
   * @param context - the spec and the collector.
   * @returns its path and method keys, or `null` when it cannot be used.
   */
  readExtension(
    extension: JsonValue,
    jsonPointer: string,
    context: ISpecContext,
  ): IMethodExtensionValue | null {
    if (typeof extension === 'string') {
      return { path: extension, declaration: {} };
    }
    const path = isJsonObject(extension) ? extension.path : undefined;
    if (!isJsonObject(extension) || typeof path !== 'string') {
      this.reportInvalidSyntax(
        jsonPointer,
        'x-stainless-method must be "<resource>.<method>", or a mapping with that path',
        context,
      );
      return null;
    }
    return this.isEveryKeyUsable(extension, jsonPointer, context)
      ? { path, declaration: this.toMethodConfig(extension) }
      : null;
  }

  /**
   * Reports a malformed `x-stainless-method`, which leaves its operation unbound.
   *
   * @param jsonPointer - where the problem is.
   * @param problem - what is wrong, as a sentence opening.
   * @param context - the spec and the collector.
   */
  reportInvalidSyntax(jsonPointer: string, problem: string, context: ISpecContext): void {
    this.schemaDiagnosticService.report(context, {
      code: 'Method/XStainlessInvalidSyntax',
      severity: DiagnosticSeverity.warning,
      message: `${problem}, so the operation is not bound.`,
      jsonPointer,
      fix: null,
    });
  }

  /**
   * Reports an `x-stainless-method` that is well formed but cannot be used.
   *
   * @param jsonPointer - where the problem is.
   * @param problem - why it cannot be used, as a sentence opening.
   * @param context - the spec and the collector.
   */
  reportInvalid(jsonPointer: string, problem: string, context: ISpecContext): void {
    this.schemaDiagnosticService.report(context, {
      code: 'Method/XStainlessInvalid',
      severity: DiagnosticSeverity.error,
      message: `${problem}, so the operation is not bound.`,
      jsonPointer,
      fix: null,
    });
  }

  /**
   * Checks every key of the mapping form, reporting each problem.
   *
   * @returns `false` when a key is misshapen or cannot apply to an annotation, so it is not used.
   */
  private isEveryKeyUsable(
    extension: IJsonObject,
    jsonPointer: string,
    context: ISpecContext,
  ): boolean {
    const entries = Object.entries(extension);
    const misshapen = entries.find(([key, value]) => {
      const rule = methodExtensionKeyRules[key];
      return rule !== undefined && !rule.isSatisfiedBy(value);
    });
    if (misshapen !== undefined) {
      const [key] = misshapen;
      const description = methodExtensionKeyRules[key]?.description ?? '';
      this.reportInvalidSyntax(
        `${jsonPointer}/${key}`,
        `x-stainless-method.${key} must be ${description}`,
        context,
      );
      return false;
    }
    const bound = entries.find(
      ([key, value]) => boundMethodKeys.includes(key) && !(key === 'type' && value === 'http'),
    );
    if (bound !== undefined) {
      this.reportInvalid(
        `${jsonPointer}/${bound[0]}`,
        `x-stainless-method binds the operation it sits on as an http method, so it cannot set ${bound[0]}`,
        context,
      );
      return false;
    }
    return true;
  }

  /**
   * Reports each key of an `x-stainless-method` mapping the SDK model does not read: a documented
   * method key not honoured yet, or an unknown one. Called only for an annotation that binds its
   * operation, so one the config wins raises nothing more.
   *
   * @param extension - the value, already read by `readExtension`.
   * @param jsonPointer - the extension's pointer.
   * @param context - the spec and the collector.
   */
  reportUnreadKeys(extension: JsonValue, jsonPointer: string, context: ISpecContext): void {
    if (!isJsonObject(extension)) {
      return;
    }
    Object.keys(extension).forEach((key) => {
      this.reportUnreadKey(key, `${jsonPointer}/${key}`, context);
    });
  }

  /** Reports a method key the SDK model does not read: documented but not honoured, or unknown. */
  private reportUnreadKey(key: string, jsonPointer: string, context: ISpecContext): void {
    if (methodExtensionKeyRules[key] !== undefined || boundMethodKeys.includes(key)) {
      return;
    }
    const owner = this.keyOwnershipRegistryService.ownerOf(`${methodKeyPathPrefix}${key}`);
    this.schemaDiagnosticService.report(
      context,
      owner === null
        ? {
            code: 'Config/UndocumentedKey',
            severity: DiagnosticSeverity.warning,
            message: `${key} is not a key of x-stainless-method, so it is ignored.`,
            jsonPointer,
            fix: `Use one of: ${Object.keys(methodExtensionKeyRules).join(', ')}.`,
          }
        : {
            code: 'Config/NotYetHonoured',
            severity: DiagnosticSeverity.error,
            message: `x-stainless-method.${key} is not honoured yet; it would change the generated method.`,
            jsonPointer,
            fix: null,
            detail: `Owner: ${owner.feature}.`,
          },
    );
  }

  /** Reads the method keys of a checked mapping, whose values have their shapes. */
  private toMethodConfig(value: IJsonObject): IMethodConfig {
    const { skip, document, unwrap_response: unwrapResponse, paginated } = value;
    return {
      skip: typeof skip === 'boolean' ? skip : this.targetAttributeService.readTextList(skip),
      only: this.targetAttributeService.readTextList(value.only),
      deprecated: this.targetAttributeService.readDeprecated(value.deprecated),
      document: typeof document === 'boolean' ? document : undefined,
      positional_params: this.targetAttributeService.readTextList(value.positional_params),
      unwrap_response:
        typeof unwrapResponse === 'string' || typeof unwrapResponse === 'boolean'
          ? unwrapResponse
          : undefined,
      body_param_name: this.targetAttributeService.readText(value.body_param_name),
      paginated:
        typeof paginated === 'string' || typeof paginated === 'boolean' ? paginated : undefined,
    };
  }
}
