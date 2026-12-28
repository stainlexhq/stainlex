import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IConfigLocation,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import type { Ajv, ErrorObject, SchemaObject, ValidateFunction } from 'ajv';

import { targetsSection } from '../constants/config-sections.constant.js';
import { defaultSections } from '../constants/default-sections.constant.js';
import { deprecatedKeys } from '../constants/deprecated-keys.constant.js';
import { documentStart } from '../constants/document-start.constant.js';
import { typescriptTarget } from '../constants/node-target-synonyms.constant.js';
import {
  emptyValueMessage,
  schemaErrorMessages,
} from '../constants/schema-error-messages.constant.js';
import type { IConfigDocument } from '../interfaces/i-config-document.js';
import type { IStainlessConfig } from '../interfaces/i-stainless-config.js';
import type { ITargetsConfig } from '../interfaces/i-targets-config.js';
import type { ConfigDiagnosticService } from './config-diagnostic.service.js';
import type { KeyPathService } from './key-path.service.js';

/** The key that published the spec to Stainless's hosted storage (F35, key mapping, config). */
const uploadSpecKeyPath = 'organization.upload_spec';

/** The deprecated spelling of the TypeScript target, read as `typescript` (F21). */
const nodeTarget: keyof ITargetsConfig = 'node';

/**
 * Ajv errors that only restate a finding already reported, so they are dropped:
 * - `if` ("must match else schema") sits beside the error that actually failed inside the branch;
 * - `propertyNames` ("property name must be valid") sits at a map beside the error its refused key
 *   failed, which is reported at that key (a header name, a deprecated map's language; M2a task 30).
 */
const summaryKeywords: ReadonlySet<string> = new Set(['if', 'propertyNames']);

/**
 * Validates a loaded config against the bundled schema, before any generation work starts (F2).
 *
 * @remarks
 * Every finding becomes a diagnostic with the YAML line, column and key path, and validation
 * carries on, so the user sees every problem in one pass (F4 "collect, don't stop").
 */
export class ConfigValidationService {
  private readonly validateConfig: ValidateFunction<IStainlessConfig>;

  /**
   * @param ajv - the shared Ajv instance, configured with `allErrors`.
   * @param configSchema - the schema to validate against: `stainlex.yml`'s, the Stainless schema with the
   *   stainlex key fragments composed in.
   * @param keyPathService - writes the key path of each violation.
   * @param configDiagnosticService - records the deprecated keys and applied defaults.
   */
  constructor(
    ajv: Ajv,
    configSchema: SchemaObject,
    private readonly keyPathService: KeyPathService,
    private readonly configDiagnosticService: ConfigDiagnosticService,
  ) {
    this.validateConfig = ajv.compile(configSchema);
  }

  /**
   * Validates one config document.
   *
   * @param document - the loaded config.
   * @param collector - receives `Config/DuplicateKey` and `Config/SchemaViolation` errors, and the
   *   `Config/Deprecated` and `Config/DefaultApplied` notes.
   * @returns the typed config, deeply frozen (F2: immutable once validated), or `null` when it
   *   breaks the schema. `null` rather than an exception, because a schema error is a finding to
   *   report alongside the others, not a reason to stop reading the config.
   * @remarks
   * - An empty document is validated as an empty mapping, so it yields one finding for the missing
   *   `organization` rather than a confusing "must be object" at the root.
   * - The returned config is a copy: a deprecated key's value is also written under its
   *   replacement unless the replacement is set (both spellings are read, the new one winning), and
   *   an absent `environments`, `resources` or `readme` is filled from `defaultSections`.
   * - `targets.node` alone is renamed `targets.typescript` with a `Migration/DeprecatedTarget`
   *   Warning; beside `targets.typescript` it is that code's Fatal and nothing is renamed (F21).
   */
  validate(document: IConfigDocument, collector: DiagnosticCollector): IStainlessConfig | null {
    for (const duplicateKey of document.duplicateKeys) {
      collector.add(this.toDuplicateKeyDiagnostic(duplicateKey));
    }
    this.reportDeprecatedKeys(document, collector);
    this.reportHostedSpecUpload(document, collector);
    const data = document.data ?? {};
    if (this.validateConfig(data)) {
      const config = this.applyDeprecatedKeysAndDefaults(document, data, collector);
      this.freezeDeeply(config);
      return config;
    }
    const violations = (this.validateConfig.errors ?? [])
      .filter((error) => !summaryKeywords.has(error.keyword))
      .map((error) => this.toSchemaViolation(document, data, error));
    for (const violation of this.dropRepeated(violations)) {
      collector.add(violation);
    }
    return null;
  }

  /**
   * Raises `Migration/HostedServiceKey` (Note) when the document sets `organization.upload_spec`,
   * a key tied to Stainless's hosted spec storage (F35, OD-52).
   */
  private reportHostedSpecUpload(document: IConfigDocument, collector: DiagnosticCollector): void {
    const location = document.positions.positionOf(uploadSpecKeyPath);
    if (location !== null) {
      this.configDiagnosticService.reportHostedSpecUpload(collector, location);
    }
  }

  private reportDeprecatedKeys(document: IConfigDocument, collector: DiagnosticCollector): void {
    for (const deprecatedKey of deprecatedKeys) {
      const names = this.keyPathService.parse(deprecatedKey.keyPath);
      if (this.readNested(document.data, names) !== undefined) {
        const location = document.positions.positionOf(deprecatedKey.keyPath) ?? {
          file: document.path,
          ...documentStart,
          keyPath: deprecatedKey.keyPath,
        };
        const isReplacementSet =
          this.readNested(document.data, this.keyPathService.parse(deprecatedKey.replacement)) !==
          undefined;
        this.configDiagnosticService.reportDeprecatedKey(
          collector,
          location,
          deprecatedKey,
          isReplacementSet,
        );
      }
    }
  }

  /**
   * Copies the validated data, then lets a deprecated key stand in for an unset replacement and
   * fills the sections the Stainless schema requires but the reference gives no default for.
   */
  private applyDeprecatedKeysAndDefaults(
    document: IConfigDocument,
    data: IStainlessConfig,
    collector: DiagnosticCollector,
  ): IStainlessConfig {
    const config = structuredClone(data);
    for (const { keyPath, replacement } of deprecatedKeys) {
      this.copyDeprecatedValue(config, keyPath, replacement);
    }
    this.renameNodeTarget(document, config, collector);
    for (const [section, emptyValue] of Object.entries(defaultSections)) {
      if (!Object.hasOwn(config, section)) {
        Reflect.set(config, section, structuredClone(emptyValue));
        const location = { file: document.path, ...documentStart, keyPath: section };
        this.configDiagnosticService.reportDefaultApplied(collector, location);
      }
    }
    return config;
  }

  /**
   * Writes a deprecated key's value under its replacement, unless the replacement is set: both
   * spellings are read, the new one winning. A rename stays within one mapping.
   */
  private copyDeprecatedValue(config: object, keyPath: string, replacement: string): void {
    const names = this.keyPathService.parse(replacement);
    const parent = this.readNested(config, names.slice(0, -1));
    const value = this.readNested(config, this.keyPathService.parse(keyPath));
    if (typeof parent === 'object' && parent !== null && value !== undefined) {
      Reflect.set(parent, names.at(-1) ?? '', this.readNested(config, names) ?? value);
    }
  }

  /**
   * Reads the deprecated `targets.node` as `targets.typescript` (F21 acceptance 5), on the copy.
   *
   * @remarks
   * - A rename, not a copy: a `node` left in the config would be an enabled target with no writer.
   * - Beside `targets.typescript` it is Fatal and the config is left as written; the run stops
   *   before anything is built, so neither block is read.
   * - The block's `edition` is not carried over. `node.2025-10-08`, the only `node` edition, is no
   *   `typescript` edition, so the target resolves to the oldest `typescript` edition, as an unset
   *   one does. The Warning names the dropped value, so it is not ignored without a word (P1).
   *   Whether Stainless's `node` target built anything different from that edition is
   *   UNCONFIRMED (compatibility mode §5); output parity settles it for each customer.
   */
  private renameNodeTarget(
    document: IConfigDocument,
    config: IStainlessConfig,
    collector: DiagnosticCollector,
  ): void {
    const targets = config.targets;
    if (targets?.node === undefined) {
      return;
    }
    const keyPath = this.keyPathService.format([targetsSection, nodeTarget]);
    const isTypescriptSet = targets.typescript !== undefined;
    const nodeEdition = targets.node.edition;
    this.configDiagnosticService.reportDeprecatedTarget(
      collector,
      this.locateKey(document, keyPath),
      isTypescriptSet,
      isTypescriptSet ? null : (nodeEdition ?? null),
    );
    if (isTypescriptSet) {
      return;
    }
    const typescriptBlock = { ...targets.node };
    Reflect.deleteProperty(typescriptBlock, 'edition');
    Reflect.set(targets, typescriptTarget, typescriptBlock);
    Reflect.deleteProperty(targets, nodeTarget);
  }

  /** Places a finding at a key, or at the start of the file when the key is not in it. */
  private locateKey(document: IConfigDocument, keyPath: string): IConfigLocation {
    return (
      document.positions.positionOf(keyPath) ?? { file: document.path, ...documentStart, keyPath }
    );
  }

  private readNested(root: unknown, names: readonly string[]): unknown {
    let current = root;
    for (const name of names) {
      if (typeof current !== 'object' || current === null) {
        return undefined;
      }
      current = Reflect.get(current, name);
    }
    return current;
  }

  /**
   * Drops a violation that repeats a sentence already said about the same key. A value of the wrong
   * type fails every alternative of a union, and each says the same thing for `null`.
   */
  private dropRepeated(violations: readonly IDiagnostic[]): readonly IDiagnostic[] {
    const signatures = new Set<string>();
    return violations.filter((violation) => {
      const signature = `${violation.location.config?.keyPath ?? ''}|${violation.message}`;
      const isNew = !signatures.has(signature);
      signatures.add(signature);
      return isNew;
    });
  }

  private toDuplicateKeyDiagnostic(location: IConfigLocation): IDiagnostic {
    return {
      code: 'Config/DuplicateKey',
      severity: DiagnosticSeverity.error,
      message: `${location.keyPath} appears more than once in the same mapping; only the last value is used.`,
      location: { spec: null, config: location, surface: null },
      target: null,
      fix: `Keep one ${location.keyPath}.`,
    };
  }

  private toSchemaViolation(
    document: IConfigDocument,
    data: unknown,
    error: ErrorObject,
  ): IDiagnostic {
    const tokens = this.toKeyPathTokens(data, error);
    const keyPath = this.keyPathService.format(tokens);
    return {
      code: 'Config/SchemaViolation',
      severity: DiagnosticSeverity.error,
      message: `${keyPath === '' ? 'The config' : keyPath}: ${this.describeViolation(data, error)}.`,
      location: {
        spec: null,
        config: this.resolveLocation(document, tokens, keyPath),
        surface: null,
      },
      target: null,
      fix: null,
    };
  }

  /**
   * Says what is wrong. An empty value (`docs:`) is the same finding wherever it sits, whatever
   * type the key wanted; every other finding uses stainlex's wording for the keyword, then Ajv's.
   */
  private describeViolation(data: unknown, error: ErrorObject): string {
    const names = error.instancePath
      .split('/')
      .slice(1)
      .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
    if (this.readNested(data, names) === null) {
      return emptyValueMessage;
    }
    return schemaErrorMessages[error.keyword] ?? error.message ?? 'is not valid';
  }

  /**
   * Turns an Ajv error into key-path tokens. A missing required key is addressed by its own path,
   * because that is what the user has to add, and a refused key name (`propertyNames`) by that name,
   * because that is what the user has to rename.
   */
  private toKeyPathTokens(data: unknown, error: ErrorObject): readonly string[] {
    const tokens: string[] = [];
    let current = data;
    for (const segment of error.instancePath.split('/').slice(1)) {
      const name = segment.replaceAll('~1', '/').replaceAll('~0', '~');
      tokens.push(this.keyPathService.toToken(name, Array.isArray(current)));
      current = typeof current === 'object' && current !== null ? Reflect.get(current, name) : null;
    }
    const missingProperty: unknown = error.params.missingProperty;
    const namedKey = typeof missingProperty === 'string' ? missingProperty : error.propertyName;
    return namedKey === undefined
      ? tokens
      : [...tokens, this.keyPathService.toToken(namedKey, false)];
  }

  /**
   * Places a violation at its key or, when the key is missing, at its nearest present ancestor.
   */
  private resolveLocation(
    document: IConfigDocument,
    tokens: readonly string[],
    keyPath: string,
  ): IConfigLocation {
    for (let length = tokens.length; length > 0; length -= 1) {
      const ancestor = document.positions.positionOf(
        this.keyPathService.format(tokens.slice(0, length)),
      );
      if (ancestor !== null) {
        return { ...ancestor, keyPath };
      }
    }
    return { file: document.path, ...documentStart, keyPath };
  }

  private freezeDeeply(value: unknown): void {
    if (typeof value !== 'object' || value === null) {
      return;
    }
    Object.freeze(value);
    for (const child of Object.values(value)) {
      this.freezeDeeply(child);
    }
  }
}
