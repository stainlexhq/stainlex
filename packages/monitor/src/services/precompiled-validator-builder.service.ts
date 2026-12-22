import { Ajv } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';
import standaloneCodeImport from 'ajv/dist/standalone/index.js';

import {
  documentValidatorOptions,
  responseValidatorOptions,
} from '../constants/validator-options.constant.js';
import type { IAjvRuntimeHelpers } from '../interfaces/i-ajv-runtime-helpers.js';
import type { IPrecompiledValidatorBuild } from '../interfaces/i-precompiled-validator-build.js';
import type { IResolvedResponseSchema } from '../interfaces/i-resolved-response-schema.js';
import { monitorCheckFileSchema } from '../schemas/monitor-check-file.schema.js';
import { monitorEnvironmentsFileSchema } from '../schemas/monitor-environments-file.schema.js';
import { monitorSettingsFileSchema } from '../schemas/monitor-settings.schema.js';
import { monitorStateSchema } from '../schemas/monitor-state.schema.js';
import { resolveCommonJsDefault } from './common-js-default.function.js';
import { OpenApiSchemaTranslatorService } from './openapi-schema-translator.service.js';

/** Ajv's standalone code generator, whichever way the loader shapes its CommonJS default export. */
const standaloneCode = resolveCommonJsDefault(standaloneCodeImport);

/** Ajv's option that keeps each compiled validator's source, which standalone code reads. */
const sourceCodeOption = { code: { source: true } };

/** The Ajv runtime helpers a factory reads from its `helpers` parameter, by the name Ajv's `require` gives them. */
const helperNames: ReadonlySet<string> = new Set<keyof IAjvRuntimeHelpers>(['ucs2length', 'equal']);

/** A standalone module's `require` of an Ajv runtime helper, as Ajv emits it even for ES modules (spike 1002). */
const helperRequirePattern = /require\("ajv\/dist\/runtime\/([a-z0-9_]+)"\)\.default/g;

/** Any `require` call left after the helpers are rewritten. */
const remainingRequirePattern = /\brequire\s*\(/;

/** The document validators every bundle holds, by export name, which is also the key each schema is added under. */
const documentSchemas = {
  checkFile: monitorCheckFileSchema,
  environmentsFile: monitorEnvironmentsFileSchema,
  state: monitorStateSchema,
};

/**
 * Pre-compiles a bundle's validators with Ajv's standalone code (F48, M16 design §6 step 4, appendix §B.3), so a
 * serverless runner compiles nothing at run time and Workers never meet `new Function`.
 *
 * @remarks
 * The options are the run's own (`documentValidatorOptions`, `responseValidatorOptions`; `Ajv2020` for OpenAPI 3.1),
 * and each response schema goes through the same translator, so a bundled run validates as `monitor run` does. Ajv's
 * standalone code is CommonJS-shaped (`exports.x = …`, `require("ajv/dist/runtime/…")`): each family is emitted into
 * its own function scope with a local `exports` object, and each helper `require` becomes a read of the factory's
 * `helpers`, so the module imports nothing and calls no `require`. The output is a pure function of the schemas:
 * response schemas are emitted sorted by pointer.
 */
export class PrecompiledValidatorBuilderService {
  private readonly translator = new OpenApiSchemaTranslatorService();

  /**
   * Emits the validator factory of a bundle's data module.
   *
   * @param responseSchemas - every response schema a `matchesSchema` step can reach, as `ResponseSchemaService`
   *   resolves them (one spec, so one OpenAPI version); a repeated pointer is emitted once.
   * @param isHoldingSettings - whether the bundle holds `config.yml`: only then is its validator emitted, so a bundle
   *   without it is unchanged (M17 ruling R11).
   * @returns `export function createPrecompiledValidators(helpers) { … }` and how many validators it builds. A
   *   response schema Ajv cannot compile, or whose code needs a helper the runtimes do not bundle, is left out: its
   *   assertion then skips at run time, never passes.
   * @throws Error when a document schema's code needs a helper the runtimes do not bundle, a fault in stainlex.
   */
  build(
    responseSchemas: readonly IResolvedResponseSchema[],
    isHoldingSettings = false,
  ): IPrecompiledValidatorBuild {
    const documents = new Ajv({ ...documentValidatorOptions, ...sourceCodeOption });
    const exportNames: Record<string, string> = {};
    const schemas = isHoldingSettings
      ? { ...documentSchemas, settingsFile: monitorSettingsFileSchema }
      : documentSchemas;
    for (const [name, schema] of Object.entries(schemas)) {
      documents.addSchema(schema, name);
      exportNames[name] = name;
    }
    const documentCode = this.toHelperReads(standaloneCode(documents, exportNames));
    if (documentCode === null) {
      throw new Error('A monitor document schema needs an Ajv runtime helper no runtime bundles.');
    }
    const responseBlocks = this.buildResponseBlocks(responseSchemas);
    const factorySource = [
      'export function createPrecompiledValidators(helpers) {',
      `const documents = {};`,
      this.toScope(documentCode, 'documents'),
      'const responses = {};',
      ...responseBlocks.map((block) => this.toScope(block, 'responses')),
      `return { checkFile: documents.checkFile, environmentsFile: documents.environmentsFile, ${isHoldingSettings ? 'settingsFile: documents.settingsFile, ' : ''}state: documents.state, responses: Object.freeze(responses) };`,
      '}',
    ].join('\n');
    return {
      factorySource,
      validatorCount: Object.keys(schemas).length + responseBlocks.length,
    };
  }

  /**
   * Emits one standalone block per response schema, sorted by pointer, each exporting its validator under its pointer.
   *
   * @param responseSchemas - the schemas.
   * @returns the blocks of the schemas that compiled, helpers already rewritten.
   */
  private buildResponseBlocks(responseSchemas: readonly IResolvedResponseSchema[]): string[] {
    const byPointer = new Map(responseSchemas.map((schema) => [schema.pointer, schema]));
    const pointers = [...byPointer.keys()].sort();
    const blocks: string[] = [];
    pointers.forEach((pointer, index) => {
      const schema = byPointer.get(pointer);
      const block =
        schema === undefined ? null : this.buildResponseBlock(schema, `response${index}`);
      if (block !== null) {
        blocks.push(block);
      }
    });
    return blocks;
  }

  /**
   * Compiles one response schema on its own Ajv instance and emits its standalone code.
   *
   * @param resolved - the schema, its pointer and its OpenAPI version.
   * @param key - the key the schema is added under.
   * @returns the block, or `null` when Ajv cannot compile it or its code needs a helper no runtime bundles.
   */
  private buildResponseBlock(resolved: IResolvedResponseSchema, key: string): string | null {
    const options = { ...responseValidatorOptions, ...sourceCodeOption };
    const ajv = resolved.openapiVersion === '3.1' ? new Ajv2020(options) : new Ajv(options);
    try {
      ajv.addSchema(this.translator.translate(resolved.schema), key);
      ajv.getSchema(key);
    } catch {
      return null;
    }
    return this.toHelperReads(standaloneCode(ajv, { [resolved.pointer]: key }));
  }

  /**
   * Rewrites each Ajv runtime helper `require` into a read of `helpers`.
   *
   * @param code - Ajv's standalone code.
   * @returns the code without its `"use strict"` prologue, or `null` when it needs a helper outside
   *   {@link helperNames} or still calls `require`.
   */
  private toHelperReads(code: string): string | null {
    const isSupported = [...code.matchAll(helperRequirePattern)].every(
      ([, name]) => name !== undefined && helperNames.has(name),
    );
    const rewritten = code
      .replace(/^"use strict";/, '')
      .replace(helperRequirePattern, (_match, name: string) => `helpers.${name}`);
    return isSupported && !remainingRequirePattern.test(rewritten) ? rewritten : null;
  }

  /**
   * Wraps one standalone block in its own scope, so two blocks' `validate10` never collide.
   *
   * @param code - the block.
   * @param target - the object its `exports.x = …` writes to.
   * @returns `((exports) => { … })(<target>);`
   */
  private toScope(code: string, target: string): string {
    return `((exports) => {\n${code}\n})(${target});`;
  }
}
