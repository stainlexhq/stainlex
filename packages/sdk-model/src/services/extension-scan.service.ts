import { isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { ISpecDocument } from '@stainlex/openapi';

import { extensionCatalogue } from '../constants/extension-catalogue.constant.js';
import {
  foreignExtensionPrefixes,
  readExtensionPrefixes,
} from '../constants/extension-prefixes.constant.js';
import { findSuccessStatus } from '../constants/openapi.constant.js';
import { specDataKeys, specNodeChildren } from '../constants/spec-node-children.constant.js';
import { SpecNodeKind } from '../enums/spec-node-kind.enum.js';
import type { IExtensionDefinition } from '../interfaces/i-extension-definition.js';
import type { IExtensionFinding } from '../interfaces/i-extension-finding.js';
import type { IExtensionNode } from '../interfaces/i-extension-node.js';
import type { IExtensionScanContext } from '../interfaces/i-extension-scan-context.js';
import type { IExtensionScanParts } from '../interfaces/i-extension-scan-parts.js';
import type { IExtensionSite } from '../interfaces/i-extension-site.js';
import type { IExtensionWalk } from '../interfaces/i-extension-walk.js';
import type { IHonouredExtension } from '../interfaces/i-honoured-extension.js';
import { overrideSchemaName } from './extension-value.service.js';

/**
 * Reads every `x-stainless-*` and `x-stainlex-*` extension of a spec and checks it against F8's catalogue: where it
 * sits, what shape its value has, and whether stainlex acts on it yet (P1).
 *
 * @remarks
 * The scan reads `bundledDocument`: the spec after `openapi.transforms` and before validation
 * drops keys, so an extension a transform adds is scanned and one it removes is not (F5, F8).
 *
 * Each object is classified from where it sits (`specNodeChildren`), never by resolving a `$ref`.
 * The one exception is a component schema that a request body's media type points at, which holds
 * the `requestBodySchema` placement too, because that is how specs usually share a request body.
 * The walk also records every node that uses a component schema by `$ref` (M2a task 9): a
 * component's skip and deprecation are honoured only where every use is one the SDK model reads them
 * for (`ExtensionScopeService`).
 *
 * Findings, per catalogued key:
 * 1. an `x-stainless-*` or `x-stainlex-*` key nothing catalogues: `Config/UndocumentedKey`;
 * 2. a placement the node does not hold: `OAS/ExtensionMisplaced`;
 * 3. a value of the wrong JSON kind (for an extension whose owner has no code for it):
 *    `OAS/ExtensionShapeInvalid`;
 * 4. an extension missing from the honoured list: `Config/NotYetHonoured`, tiered by F2: a Note
 *    when no generated target writes the node (nothing a configured method or declared model
 *    reaches, `$ref`s followed), otherwise the output-effect tier;
 * 5. per foreign prefix (`x-fern-`, `x-speakeasy-`) with keys in the spec, one
 *    `Import/ForeignAnnotationsUnread` Note carrying the count, located at the first key (D186).
 *
 * Keys under `example`, `default` and the like, and the values of extensions, are data and are not
 * read, with one exception: an `x-stainless-override-schema` value is the schema generation reads
 * in place of its owner (F8), so it is scanned as that schema, and its scopes are judged as if it
 * stood where its owner does. While a valid override replaces a schema, every other extension
 * beside it, or anywhere beneath the schema it replaces, is `OAS/ExtensionMisplaced`, because
 * generation never reads it. An override that is not a schema object, and
 * `x-stainless-empty-object` on a schema typed as something other than an object (a 3.1 type list
 * naming `object` is an object), are `OAS/ExtensionShapeInvalid` and ignored. A component schema a
 * parameter's schema `$ref`s holds the pagination-property placement, as the parameter's own
 * schema does.
 */
export class ExtensionScanService {
  private readonly catalogueByName: ReadonlyMap<string, IExtensionDefinition> = new Map(
    extensionCatalogue.map((definition) => [definition.name, definition]),
  );

  private readonly catalogueNames: readonly string[] = extensionCatalogue.map(({ name }) => name);

  /**
   * @param parts - the services the scan runs.
   * @param honouredExtensions - the catalogued extensions stainlex acts on today, and where.
   */
  constructor(
    private readonly parts: IExtensionScanParts,
    private readonly honouredExtensions: readonly IHonouredExtension[],
  ) {}

  /**
   * Scans one spec and reports what is wrong with its extensions.
   *
   * @param spec - the loaded spec, whose bundled document is read.
   * @param context - the targets generated and the endpoints and models they write, which set
   *   `Config/NotYetHonoured`'s tier.
   * @param collector - receives the findings, each located at its key in the spec (or at the
   *   transform that wrote it).
   */
  scan(spec: ISpecDocument, context: IExtensionScanContext, collector: DiagnosticCollector): void {
    const walk = this.createWalk();
    this.collectSites(spec.bundledDocument, SpecNodeKind.root, [], walk);
    const writtenRoots = this.parts.specReachabilityService.listWrittenRoots(
      spec.bundledDocument,
      context,
    );
    for (const site of walk.sites) {
      const isWritten = this.parts.specReachabilityService.isWritten(
        writtenRoots,
        site.nodePointer,
      );
      const finding = this.judgeSite(site, walk, context, isWritten);
      const key = `${finding?.code ?? ''} ${site.keyPointer}`;
      if (finding !== null && !context.reportedSchemaFindings.has(key)) {
        context.reportedSchemaFindings.add(key);
        collector.add({
          ...finding,
          location: this.parts.specPointerService.locateNode(spec.positions, site.keyPointer),
          target: null,
        });
      }
    }
    this.reportForeignAnnotations(spec, walk, collector);
  }

  /**
   * Lists the extension names a spec uses, as `scan` reads them: the catalogued keys and every
   * other `x-stainless-*` key, each once, sorted.
   *
   * @param spec - the loaded spec, whose bundled document is read.
   * @returns the distinct names in code-point order, so the list is deterministic (P3).
   * @remarks
   * It judges nothing and raises nothing: `stainlex migrate` classifies each name itself.
   */
  listExtensionNames(spec: ISpecDocument): readonly string[] {
    const walk = this.createWalk();
    this.collectSites(spec.bundledDocument, SpecNodeKind.root, [], walk);
    return [...new Set(walk.sites.map(({ name }) => name))].sort();
  }

  /** Starts a walk with nothing recorded. */
  private createWalk(): IExtensionWalk {
    return {
      sites: [],
      requestBodyReferences: new Set(),
      parameterSchemaReferences: new Set(),
      successResponsePointers: new Set(),
      overriddenPointers: new Set(),
      parameterContentSchemaPointers: new Set(),
      useReferences: new Map(),
      allOfOwnerKinds: new Map(),
      pathParameterSchemaPointers: new Set(),
      collapsedVariantPointers: new Set(),
      foreignKeyPointers: new Map(),
    };
  }

  /**
   * Walks the document's objects depth first, recording each extension key it meets.
   *
   * @param value - the node being read.
   * @param kind - what the node is.
   * @param segments - the node's path from the root.
   * @param walk - collects the sites and the request-body references.
   */
  private collectSites(
    value: JsonValue,
    kind: SpecNodeKind,
    segments: readonly string[],
    walk: IExtensionWalk,
  ): void {
    if (isJsonArray(value)) {
      const itemKind = specNodeChildren[kind].other;
      if (itemKind !== null) {
        value.forEach((item, index) => {
          this.collectSites(item, itemKind, [...segments, String(index)], walk);
        });
      }
    } else if (typeof value === 'object' && value !== null) {
      this.collectEntries({ node: value, kind, segments }, walk);
    }
  }

  /**
   * Reads the keys of one object: an extension is recorded and not entered, anything else is
   * entered as the kind its parent says it is.
   */
  private collectEntries(owner: IExtensionNode, walk: IExtensionWalk): void {
    const { node, kind, segments } = owner;
    this.recordReferences(owner, walk);
    if (
      this.parts.extensionValueService.isSchemaKind(kind) &&
      this.parts.extensionValueService.isSchemaValue(node[overrideSchemaName])
    ) {
      walk.overriddenPointers.add(this.parts.specPointerService.format(segments));
    }
    for (const [key, child] of Object.entries(node)) {
      const isExtension = !specNodeChildren[kind].isNameMap && key.startsWith('x-');
      if (isExtension) {
        this.recordSite(key, owner, walk);
        this.recordForeignKey(key, owner, walk);
      }
      const childKind = isExtension
        ? this.resolveExtensionKind(kind, key)
        : this.resolveChildKind(kind, key);
      if (childKind !== null) {
        this.collectSites(child, childKind, [...segments, key], walk);
      }
    }
  }

  /**
   * Records the `$ref` a request body's or a parameter's schema is written as, an operation's
   * success response, every use of a component schema, the kind of a schema holding an `allOf`,
   * and a path parameter's own schema.
   */
  private recordReferences(owner: IExtensionNode, walk: IExtensionWalk): void {
    if (owner.kind === SpecNodeKind.operation) {
      this.recordSuccessResponse(owner, walk);
    }
    this.parts.componentUseService.recordUses(owner, walk);
    const reference = owner.node.$ref;
    if (typeof reference !== 'string') {
      return;
    }
    if (owner.kind === SpecNodeKind.requestBodySchema) {
      walk.requestBodyReferences.add(reference);
    }
    if (owner.kind === SpecNodeKind.parameterSchema) {
      walk.parameterSchemaReferences.add(reference);
    }
  }

  /**
   * Records an operation's success response, as `EndpointShapeService` chooses it (its first `2xx`
   * or `2XX` status in code-unit order), and the `components.responses` entry it `$ref`s.
   */
  private recordSuccessResponse(operation: IExtensionNode, walk: IExtensionWalk): void {
    const { responses } = operation.node;
    if (responses === undefined || !isJsonObject(responses)) {
      return;
    }
    const status = findSuccessStatus(Object.keys(responses));
    if (status === undefined) {
      return;
    }
    const segments = [...operation.segments, 'responses', status];
    walk.successResponsePointers.add(this.parts.specPointerService.format(segments));
    const response = responses[status];
    const reference = response !== undefined && isJsonObject(response) ? response.$ref : undefined;
    if (typeof reference === 'string' && reference.startsWith('#/')) {
      walk.successResponsePointers.add(reference.slice(1));
    }
  }

  /**
   * Decides whether an extension's value is entered: only an `x-stainless-override-schema` on a
   * schema is, as the schema it replaces, so it is read as its owner's kind. Every other extension
   * value is data.
   */
  private resolveExtensionKind(kind: SpecNodeKind, key: string): SpecNodeKind | null {
    return key === overrideSchemaName && this.parts.extensionValueService.isSchemaKind(kind)
      ? kind
      : null;
  }

  /**
   * Decides what a child of an object is.
   *
   * @returns its kind, or `null` for a value the scan never enters (data, or a key it does not read).
   */
  private resolveChildKind(kind: SpecNodeKind, key: string): SpecNodeKind | null {
    const children = specNodeChildren[kind];
    if (children.isNameMap) {
      return children.other;
    }
    return specDataKeys.includes(key) ? null : (children.named[key] ?? children.other);
  }

  /** Records a key beginning with a foreign vendor's prefix, which `build` never reads. */
  private recordForeignKey(name: string, owner: IExtensionNode, walk: IExtensionWalk): void {
    const prefix = foreignExtensionPrefixes.find((candidate) => name.startsWith(candidate));
    if (prefix !== undefined) {
      const pointer = this.parts.specPointerService.format([...owner.segments, name]);
      walk.foreignKeyPointers.set(prefix, [
        ...(walk.foreignKeyPointers.get(prefix) ?? []),
        pointer,
      ]);
    }
  }

  /** Raises one `Import/ForeignAnnotationsUnread` Note per foreign prefix the walk met, in prefix order. */
  private reportForeignAnnotations(
    spec: ISpecDocument,
    walk: IExtensionWalk,
    collector: DiagnosticCollector,
  ): void {
    for (const prefix of foreignExtensionPrefixes) {
      const pointers = walk.foreignKeyPointers.get(prefix) ?? [];
      const [firstPointer] = pointers;
      if (firstPointer !== undefined) {
        collector.add({
          code: 'Import/ForeignAnnotationsUnread',
          severity: DiagnosticSeverity.note,
          message: `${pointers.length} ${prefix}* annotation${pointers.length === 1 ? ' is' : 's are'} not read: stainlex converts them to config once, at import.`,
          fix: 'Run `stainlex migrate` to preview the mapping.',
          location: this.parts.specPointerService.locateNode(spec.positions, firstPointer),
          target: null,
        });
      }
    }
  }

  /** Records a key stainlex catalogues or that looks like a Stainless or stainlex extension. */
  private recordSite(name: string, owner: IExtensionNode, walk: IExtensionWalk): void {
    if (
      this.catalogueByName.has(name) ||
      readExtensionPrefixes.some((prefix) => name.startsWith(prefix))
    ) {
      walk.sites.push({
        ...owner,
        name,
        nodePointer: this.parts.specPointerService.format(owner.segments),
        keyPointer: this.parts.specPointerService.format([...owner.segments, name]),
      });
    }
  }

  /**
   * Decides what, if anything, is wrong with one extension.
   *
   * @param isWritten - whether a generated target writes the node the extension sits on.
   * @returns the finding without its location, or `null` when the extension is placed, shaped and
   *   honoured correctly.
   */
  private judgeSite(
    site: IExtensionSite,
    walk: IExtensionWalk,
    context: IExtensionScanContext,
    isWritten: boolean,
  ): IExtensionFinding | null {
    const definition = this.catalogueByName.get(site.name);
    if (definition === undefined) {
      return this.buildUndocumentedFinding(site.name);
    }
    const placements = this.parts.extensionValueService.listNodePlacements(site, walk);
    if (this.parts.extensionValueService.isReplaced(site, walk.overriddenPointers)) {
      return {
        code: 'OAS/ExtensionMisplaced',
        severity: DiagnosticSeverity.warning,
        message: `${site.name} sits in a schema an x-stainless-override-schema replaces, so it is ignored; move it into the override.`,
        fix: null,
      };
    }
    if (!definition.placements.some((placement) => placements.includes(placement))) {
      return {
        code: 'OAS/ExtensionMisplaced',
        severity: DiagnosticSeverity.warning,
        message: `${site.name} is not valid on a ${site.kind} node; valid placements: ${definition.placements.join(', ')}.`,
        fix: null,
      };
    }
    const shapeProblem = this.parts.extensionValueService.findShapeProblem(site, definition);
    if (shapeProblem !== null) {
      return {
        code: 'OAS/ExtensionShapeInvalid',
        severity: DiagnosticSeverity.warning,
        message: `${site.name} must be ${shapeProblem}, so it is ignored.`,
        fix: null,
      };
    }
    return this.isHonoured(site, walk, context)
      ? null
      : this.buildNotYetHonouredFinding(definition, context, isWritten);
  }

  /** The owner a not-yet-honoured finding names: the honoured list's remaining owner, else the catalogue's. */
  private resolveRemainingOwner(definition: IExtensionDefinition): string {
    const honoured = this.honouredExtensions.find(({ name }) => name === definition.name);
    return honoured?.remainingOwner ?? definition.owner;
  }

  /** Whether an extension is honoured where it sits: listed, and inside its scope. */
  private isHonoured(
    site: IExtensionSite,
    walk: IExtensionWalk,
    context: IExtensionScanContext,
  ): boolean {
    const honoured = this.honouredExtensions.find(({ name }) => name === site.name);
    return (
      honoured !== undefined &&
      this.parts.extensionScopeService.isWithinScope(honoured.scope, site, walk, context)
    );
  }

  private buildUndocumentedFinding(name: string): IExtensionFinding {
    const suggestion = this.parts.keyOwnershipRegistryService.findNearestName(
      name,
      this.catalogueNames,
    );
    return {
      code: 'Config/UndocumentedKey',
      severity: DiagnosticSeverity.warning,
      message: `${name} is not a documented ${name.startsWith('x-stainlex-') ? 'stainlex' : 'Stainless'} extension.`,
      fix: suggestion === null ? null : `Did you mean ${suggestion}?`,
    };
  }

  private buildNotYetHonouredFinding(
    definition: IExtensionDefinition,
    context: IExtensionScanContext,
    isWritten: boolean,
  ): IExtensionFinding {
    const outcome = isWritten
      ? this.parts.unhonouredKeyReportService.resolveExtensionTier(
          definition.owner,
          context.enabledTargets,
          context.generatedTargets,
          context.verdictTargets ?? context.generatedTargets,
        )
      : {
          severity: DiagnosticSeverity.note,
          reason: 'no generated target writes the node it sits on',
        };
    return {
      code: 'Config/NotYetHonoured',
      severity: outcome.severity,
      message: `${definition.name} is not honoured yet; ${outcome.reason}.`,
      fix: null,
      detail: `Owner: ${this.resolveRemainingOwner(definition)}.`,
    };
  }
}
