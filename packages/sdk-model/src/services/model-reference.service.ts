import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type {
  ReferenceResolverService,
  SpecPointerService,
  TransformTargetService,
} from '@stainlex/openapi';

import { specNodeChildren } from '../constants/spec-node-children.constant.js';
import { SpecNodeKind } from '../enums/spec-node-kind.enum.js';
import type { IDuplicateEntryRefusal } from '../interfaces/i-duplicate-entry-refusal.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IModelDeclarationSource } from '../interfaces/i-model-declaration-source.js';
import type { ISchemaUriResolution } from '../interfaces/i-schema-uri-resolution.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';
import type { ISpecNodeChildren } from '../interfaces/i-spec-node-children.js';
import type { ModelNamingService } from './model-naming.service.js';

/** Where a bare model value such as `Account` points: `#/components/schemas/<value>`. */
const componentSchemasSegments = ['components', 'schemas'];

/** The first character of a JSONPath model value, `$.components.schemas.Account`. */
const jsonPathRoot = '$';

/**
 * The JMESPath syntax a schema-selecting query holds and a bare schema name does not need: a
 * sub-expression's `.`, an index or filter's `[`, or a pipe (`components.schemas.Account`).
 */
const jmesPathSyntaxPattern = /[.[|]/;

/** The kinds of spec node that are schemas, by where they sit (`specNodeChildren`). */
const schemaNodeKinds: readonly SpecNodeKind[] = [
  SpecNodeKind.schema,
  SpecNodeKind.parameterSchema,
  SpecNodeKind.requestBodySchema,
  SpecNodeKind.property,
  SpecNodeKind.unionVariant,
];

/** The fix of a `deduplicate` entry that names no schema, or names it as a query. */
const duplicateEntryFix =
  'List the schema by its #/components/schemas reference, its bare name or the JSON pointer of the copy.';

/** The refusal of a `deduplicate` entry that names nothing, or a node that is not a schema. */
const notFoundRefusal: IDuplicateEntryRefusal = {
  code: 'Model/NotFound',
  reason: 'names no schema',
  fix: duplicateEntryFix,
};

/**
 * Turns the schema values a model declaration writes into canonical references (F7): its
 * `openapi_uri`, and each entry of its `deduplicate`.
 *
 * @remarks
 * - `openapi_uri` is a reference (`#/components/schemas/Account`), a bare schema name (`Account`) or
 *   a JSONPath (`$…`) that must match exactly one schema (else `Model/NotFound`). A JMESPath query is
 *   valid in Stainless but not honoured yet: a value that names no component schema and holds
 *   JMESPath syntax (`.`, `[` or `|`) is `Config/NotYetHonoured` (Error), and the model is left out.
 *   How Stainless tells a JMESPath value from a bare name is UNCONFIRMED (D38, erratum 33-R3).
 * - A `deduplicate` entry is a reference (`#/components/schemas/LegacyAccount`, or the pointer of an
 *   inline copy) or a bare schema name, both UNCONFIRMED forms (ruling R9). It is looked up without
 *   following a `$ref`, so the entry is the very node that renders as the model:
 *   - a query entry, JSONPath or JMESPath, is `Config/NotYetHonoured` (Error);
 *   - an entry whose node is itself a `$ref` is `Config/NotYetHonoured` (Error), with a fix naming
 *     the schema it refers to, since no use of the spec names that node (ruling T36-a);
 *   - an entry that names nothing, or a node that is not a schema (an operation, a `responses`
 *     map), is `Model/NotFound` (Error);
 *   - an alias's `deduplicate` is `Config/NotYetHonoured` (Error): which schemas an alias could
 *     cover is UNCONFIRMED.
 *   Each is left out of the list, and its finding is located at the model's declaration.
 */
export class ModelReferenceService {
  /**
   * @param specPointerService - escapes a bare name into a reference and canonicalises a pointer.
   * @param transformTargetService - evaluates a JSONPath model value in the transforms' dialect.
   * @param referenceResolverService - looks a `deduplicate` entry up, one hop, without reporting.
   * @param modelNamingService - writes the model link each finding names.
   */
  constructor(
    private readonly specPointerService: SpecPointerService,
    private readonly transformTargetService: TransformTargetService,
    private readonly referenceResolverService: ReferenceResolverService,
    private readonly modelNamingService: ModelNamingService,
  ) {}

  /**
   * Turns a model's `openapi_uri` into a canonical reference.
   *
   * @param source - the declaration.
   * @param context - the spec and the collector.
   * @returns the reference, or `null` when there is no value, a JSONPath does not match exactly
   *   one schema (`Model/NotFound`), or the value is a JMESPath query (`Config/NotYetHonoured`).
   */
  resolveReference(
    source: IModelDeclarationSource,
    context: IModelDeclarationContext,
  ): string | null {
    const value = source.modelConfig.openapi_uri;
    if (value === undefined) {
      this.reportNotFound(source, 'gives no openapi_uri', context);
      return null;
    }
    const resolution = this.resolveSchemaUri(value, context);
    if (resolution.isQuery) {
      this.reportQuery(source, value, context);
    } else if (resolution.reference === null) {
      this.reportNotFound(source, `${value} ${resolution.problem ?? ''}`, context);
    }
    return resolution.reference;
  }

  /**
   * Turns a schema value, in any form `openapi_uri` takes, into a canonical reference without
   * reporting anything, so a model and a WebSocket method's schema URIs (F14) read one rule.
   *
   * @param value - the value: a reference, a bare schema name, a JSONPath or a JMESPath query.
   * @param context - the spec.
   * @returns the reference; or none, with why, for a JSONPath that does not match exactly one schema;
   *   or none for a JMESPath query. A reference is returned as written, unchecked.
   */
  resolveSchemaUri(value: string, context: ISpecContext): ISchemaUriResolution {
    if (value.startsWith('#')) {
      return { reference: value, problem: null, isQuery: false };
    }
    if (!value.startsWith(jsonPathRoot)) {
      return this.isJmesPathQuery(value, context)
        ? { reference: null, problem: null, isQuery: true }
        : {
            reference: `#${this.specPointerService.format([...componentSchemasSegments, value])}`,
            problem: null,
            isQuery: false,
          };
    }
    const pointers = this.transformTargetService.selectPointers(
      context.spec.bundledDocument,
      value,
    );
    if (pointers?.length !== 1) {
      const matched =
        pointers === null ? 'cannot be evaluated' : `matches ${String(pointers.length)} schemas`;
      return { reference: null, problem: `${matched}, and must match exactly one`, isQuery: false };
    }
    return { reference: `#${pointers[0] ?? ''}`, problem: null, isQuery: false };
  }

  /**
   * Turns each `deduplicate` entry into a canonical reference, in the order the entries are listed.
   *
   * @param source - the declaration.
   * @param context - the spec and the collector.
   * @returns the references of the entries that name a schema node: a reference with its pointer
   *   written canonically, a bare name as its component schema. A refused entry is reported and
   *   not returned.
   */
  resolveDuplicateReferences(
    source: IModelDeclarationSource,
    context: IModelDeclarationContext,
  ): string[] {
    return (source.modelConfig.deduplicate ?? []).flatMap((entry) => {
      const reference = this.toDuplicateReference(entry);
      const refusal = this.findDuplicateRefusal(entry, reference, source, context);
      if (refusal === null && reference !== null) {
        return [reference];
      }
      this.reportDuplicateRefusal(entry, refusal ?? notFoundRefusal, source, context);
      return [];
    });
  }

  /** Reports a `deduplicate` entry that is left out of the model's list, as an Error. */
  private reportDuplicateRefusal(
    entry: string,
    refusal: IDuplicateEntryRefusal,
    source: IModelDeclarationSource,
    context: IModelDeclarationContext,
  ): void {
    context.collector.add({
      code: refusal.code,
      severity: DiagnosticSeverity.error,
      message: `The model ${this.modelNamingService.formatModelLink(source.resourcePath, source.configName)} lists ${entry} in deduplicate, which ${refusal.reason}, so it is left out.`,
      location: source.location,
      target: null,
      fix: refusal.fix,
      ...(refusal.detail === undefined ? {} : { detail: refusal.detail }),
    });
  }

  /**
   * Reports a model whose schema cannot be found, which is left out.
   *
   * @param source - the declaration.
   * @param problem - what is wrong, worded to follow the model's link.
   * @param context - the collector.
   */
  reportNotFound(
    source: IModelDeclarationSource,
    problem: string,
    context: IModelDeclarationContext,
  ): void {
    context.collector.add({
      code: 'Model/NotFound',
      severity: DiagnosticSeverity.error,
      message: `The model ${this.modelNamingService.formatModelLink(source.resourcePath, source.configName)} ${problem}, so it is left out.`,
      location: source.location,
      target: null,
      fix: 'Name exactly one schema: a #/components/schemas reference, a bare schema name or a JSONPath.',
    });
  }

  /**
   * Reports a model that names its schema with a JMESPath query, which is not honoured yet
   * (`Config/NotYetHonoured`, Error), so the model is left out.
   */
  private reportQuery(
    source: IModelDeclarationSource,
    value: string,
    context: IModelDeclarationContext,
  ): void {
    context.collector.add({
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.error,
      message: `The model ${this.modelNamingService.formatModelLink(source.resourcePath, source.configName)} names its schema with the JMESPath query ${value}, which is not honoured yet, so it is left out.`,
      location: source.location,
      target: null,
      detail: 'Owner: F7.',
      fix: 'Name the schema with a #/components/schemas reference, a bare schema name or a JSONPath.',
    });
  }

  /**
   * Writes a `deduplicate` entry as the canonical reference its node is keyed by: a reference with
   * its fragment percent-decoded and its pointer re-escaped, so it equals the pointer a schema walk
   * writes, or a bare name as its component schema.
   *
   * @returns the reference, or `null` for a reference whose fragment is no JSON pointer.
   */
  private toDuplicateReference(entry: string): string | null {
    if (!entry.startsWith('#')) {
      return `#${this.specPointerService.format([...componentSchemasSegments, entry])}`;
    }
    let fragment: string;
    try {
      fragment = decodeURIComponent(entry.slice('#'.length));
    } catch {
      return null;
    }
    const segments = this.specPointerService.parse(fragment);
    return segments === null ? null : `#${this.specPointerService.format(segments)}`;
  }

  /**
   * Decides whether a `deduplicate` entry is refused: an alias's, a query, a `$ref` node, or a node
   * that is missing or is not a schema.
   *
   * @param entry - the entry as written.
   * @param reference - its canonical reference, or `null` when it cannot be written as one.
   * @param source - the declaration.
   * @param context - the spec.
   * @returns the refusal, or `null` for an entry that names a schema node.
   */
  private findDuplicateRefusal(
    entry: string,
    reference: string | null,
    source: IModelDeclarationSource,
    context: IModelDeclarationContext,
  ): IDuplicateEntryRefusal | null {
    if (source.modelConfig.type === 'alias') {
      return {
        code: 'Config/NotYetHonoured',
        reason: 'an alias does not take yet',
        detail: 'Owner: F7.',
        fix: 'Move deduplicate to the model the alias points to.',
      };
    }
    const isQuery =
      entry.startsWith(jsonPathRoot) ||
      (!entry.startsWith('#') && this.isJmesPathQuery(entry, context));
    if (isQuery) {
      return {
        code: 'Config/NotYetHonoured',
        reason: 'is a query that is not honoured yet',
        detail: 'Owner: F7.',
        fix: duplicateEntryFix,
      };
    }
    return this.findNodeRefusal(reference, context);
  }

  /**
   * Looks an entry's node up without following a `$ref` (ruling T36-a).
   *
   * @remarks
   * - The position is checked first, so a node that is no schema is `Model/NotFound` even when it
   *   is a `$ref` (a response that refers to a shared response, say). The `$ref` refusal's fix
   *   names the target only when the target is a schema.
   * - The canonical reference is already percent-decoded (`toDuplicateReference`), and `lookUp`
   *   decodes a fragment, so the reference is percent-encoded again for it: a `%` in a schema name
   *   is decoded once, not twice.
   *
   * @returns a refusal for a `$ref` node, or for a node that is missing or is not a schema; `null`
   *   for a schema node.
   */
  private findNodeRefusal(
    reference: string | null,
    context: IModelDeclarationContext,
  ): IDuplicateEntryRefusal | null {
    if (reference === null || !this.isSchemaNode(reference)) {
      return notFoundRefusal;
    }
    const node = this.referenceResolverService.lookUp(context.spec, encodeURI(reference));
    if (node?.$ref !== undefined) {
      return {
        code: 'Config/NotYetHonoured',
        reason: `is a $ref to ${node.$ref}, not a schema`,
        fix: this.isSchemaNode(node.$ref)
          ? `List the schema it refers to, ${node.$ref}, in deduplicate.`
          : duplicateEntryFix,
      };
    }
    return node === null ? notFoundRefusal : null;
  }

  /**
   * Whether a reference points at a schema, judged by where its node sits in the spec
   * (`specNodeChildren`), as the extension scan judges a node, never by its content.
   */
  private isSchemaNode(reference: string): boolean {
    let kind: SpecNodeKind = SpecNodeKind.root;
    for (const segment of this.specPointerService.parse(reference.slice('#'.length)) ?? []) {
      const children: ISpecNodeChildren = specNodeChildren[kind];
      const isNamed = !children.isNameMap && Object.hasOwn(children.named, segment);
      const namedKind = isNamed ? children.named[segment] : undefined;
      kind = namedKind ?? children.other ?? SpecNodeKind.other;
    }
    return schemaNodeKinds.includes(kind);
  }

  /**
   * Whether a model value is a JMESPath query: it names no component schema and holds JMESPath
   * syntax (`.`, `[` or `|`). How Stainless tells a query from a bare name is UNCONFIRMED (erratum
   * 33-R3).
   */
  private isJmesPathQuery(value: string, context: ISpecContext): boolean {
    const isComponentName = context.spec.document.components?.schemas?.[value] !== undefined;
    return !isComponentName && jmesPathSyntaxPattern.test(value);
  }
}
