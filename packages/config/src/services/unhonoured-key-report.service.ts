import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { targetsSection } from '../constants/config-sections.constant.js';
import { nodeTargetSynonyms } from '../constants/node-target-synonyms.constant.js';
import {
  filterGeneratedTargets,
  resolveNoWriterTier,
  resolveOutputEffectTier,
  resolveOwnedExtensionTier,
} from '../constants/not-yet-honoured-tiers.constant.js';
import { targetDependencies } from '../constants/target-dependencies.constant.js';
import {
  toNotYetHonouredFinding,
  toOpenApiTargetMissingFinding,
} from '../constants/unhonoured-key-findings.constant.js';
import type { IConfigDocument } from '../interfaces/i-config-document.js';
import type { IKeyOwnershipEntry } from '../interfaces/i-key-ownership-entry.js';
import type { INotYetHonouredOutcome } from '../interfaces/i-not-yet-honoured-outcome.js';
import type { IUnhonouredKeyFinding } from '../interfaces/i-unhonoured-key-finding.js';
import type { IUnhonouredKeyReportRequest } from '../interfaces/i-unhonoured-key-report-request.js';
import type { IUnhonouredKeyReportScope } from '../interfaces/i-unhonoured-key-report-scope.js';
import type { IUnhonouredKeyRules } from '../interfaces/i-unhonoured-key-rules.js';
import type { KeyOwnershipRegistryService } from './key-ownership-registry.service.js';
import type { KeyPathService } from './key-path.service.js';

/** What an undocumented key fails to be, completing `Config/UndocumentedKey`'s sentence. */
const unknownConfigKeySubject = 'a documented Stainless config key';
const unknownTargetSubject = 'a known Stainless target';

/** The target that writes the published OpenAPI spec (F32). */
const openapiTarget = 'openapi';

/**
 * Makes sure no config key is silently dropped (P1): every key stainlex does not honour, and every
 * key nothing documents, becomes a diagnostic.
 *
 * @remarks
 * Keys are inspected depth first in source order, and each decides whether its children are
 * inspected too:
 * 1. A name under `targets`: unknown is `Config/UndocumentedKey` at Error (D18, ruling R4); an
 *    enabled target whose dependency is not enabled is `Config/TargetDependencyMissing` at Error
 *    (F20); a skipped target raises no target finding, and its block is still walked for unknown
 *    keys; an enabled target with no writer is one `Config/NotYetHonoured` Warning, and its block is
 *    walked the same way. An unhonoured key inside any target with no writer raises nothing more.
 * 2. An honoured key, or a container above one (`client_settings`, `organization`), raises nothing;
 *    the walk continues where documented keys lie beneath it.
 * 3. A documented key that is not honoured raises `Config/NotYetHonoured`, unless it is set to the
 *    documented default its report waits for (`documentedDefaultKeys`). F2's tiers set the
 *    severity, in order: a key of a target with no writer is a Warning (the target is skipped); a
 *    key that changes the published OpenAPI spec, not the SDK (`publishedSpecKeys`, F36) is honoured
 *    when the `openapi` target is generated, else a Note, which is `Docs/OpenApiTargetMissing` when
 *    that target is not enabled (M20 task 1547);
 *    a key whose effect Stainless never documented is a Warning (D22); a key that would change a
 *    generated target's output is an Error (P2); anything else is a Note. The walk continues into
 *    its documented keys, but a descendant is reported only when no reported ancestor already
 *    covers it with the same feature and severity. So one `pagination` block is one Error, while a
 *    D22 key inside an unhonoured block (`…streaming.synthesize_event_and_data_properties`) still
 *    gets its own Warning, and a sub-key owned by a different feature names that feature.
 * 4. An undocumented container of documented keys raises nothing; any other undocumented key is a
 *    `Config/UndocumentedKey` Warning naming the nearest documented key.
 *
 * A `node` target name is read as `typescript` (`nodeTargetSynonyms`, F21), in the key paths and in
 * the enabled targets alike, so a `targets.node` key gets exactly the finding its
 * `targets.typescript` twin gets: `targets.node.publish.npm` keeps F39's and
 * `targets.node.options.mcp_server` F31's (M2c task 103).
 *
 * Shipped targets come from the caller (core's writer registry), because config sits below the
 * writer kit and must not import it.
 */
export class UnhonouredKeyReportService {
  /**
   * @param keyOwnershipRegistryService - says who owns a key and suggests corrections.
   * @param keyPathService - reads key paths and matches them against patterns.
   * @param rules - the honoured, D22 and documented-default key lists.
   */
  constructor(
    private readonly keyOwnershipRegistryService: KeyOwnershipRegistryService,
    private readonly keyPathService: KeyPathService,
    private readonly rules: IUnhonouredKeyRules,
  ) {}

  /**
   * Reports every unhonoured and undocumented key of one config.
   *
   * @param request - the loaded config, the targets it enables (`node` is read as `typescript`),
   *   the targets with a registered writer, the `build --target` selection, if any (R41), and the
   *   collector that receives the findings.
   */
  report(request: IUnhonouredKeyReportRequest): void {
    const { document, shippedTargets, selectedTargets } = request;
    const targets = request.enabledTargets.map((target) => this.resolveTargetName(target));
    const scope: IUnhonouredKeyReportScope = {
      ...request,
      enabledTargets: targets,
      generatedTargets: this.listGeneratedTargets(targets, shippedTargets, selectedTargets),
      reportedBlocks: [],
    };
    // Key paths come parent first, so a skipped block is the run of paths just after its root.
    let skippedBlock: readonly string[] | null = null;
    for (const keyPath of document.positions.keyPaths()) {
      const tokens = this.keyPathService.parse(keyPath);
      if (skippedBlock === null || !this.isWithin(tokens, skippedBlock)) {
        skippedBlock = this.inspectKey(keyPath, tokens, scope) ? null : tokens;
      }
    }
  }

  /**
   * Decides which targets are generated: enabled and shipped (R16) and, under `build --target`,
   * selected (R41). Only their output an unhonoured key, an extension or an edition switch can
   * change, so they are the targets a verdict counts.
   *
   * @param enabledTargets - the targets the config enables.
   * @param shippedTargets - the targets with a registered writer.
   * @param selectedTargets - the targets `build --target` selected; every target when absent.
   * @returns the enabled targets that are shipped and, under `--target`, selected, in the enabled order.
   */
  listGeneratedTargets(
    enabledTargets: readonly string[],
    shippedTargets: readonly string[],
    selectedTargets: readonly string[] | undefined,
  ): readonly string[] {
    return filterGeneratedTargets(enabledTargets, shippedTargets, selectedTargets);
  }

  /**
   * Inspects one key.
   *
   * @returns `true` when its children must be inspected too.
   */
  private inspectKey(
    keyPath: string,
    tokens: readonly string[],
    scope: IUnhonouredKeyReportScope,
  ): boolean {
    if (tokens.length === 2 && tokens[0] === targetsSection) {
      return this.inspectTargetName(keyPath, tokens, scope);
    }
    // A synonym target's key is honoured when its twin is (OD-53): `node` is read as `typescript`.
    const documentedTokens = this.keyOwnershipRegistryService.parseAsDocumented(keyPath);
    if (this.isHonoured(tokens, documentedTokens)) {
      return this.keyOwnershipRegistryService.hasDocumentedDescendants(keyPath);
    }
    if (this.isAboveHonouredKey(documentedTokens)) {
      return true;
    }
    const owner = this.keyOwnershipRegistryService.ownerOf(keyPath);
    if (owner !== null) {
      this.reportNotYetHonoured(keyPath, tokens, owner, scope);
    }
    if (this.keyOwnershipRegistryService.hasDocumentedDescendants(keyPath)) {
      return true;
    }
    if (owner === null) {
      this.reportUndocumented(keyPath, DiagnosticSeverity.warning, unknownConfigKeySubject, scope);
    }
    return false;
  }

  private inspectTargetName(
    keyPath: string,
    tokens: readonly string[],
    scope: IUnhonouredKeyReportScope,
  ): boolean {
    const owner = this.keyOwnershipRegistryService.ownerOf(keyPath);
    if (owner === null) {
      // A misspelt target would otherwise drop a whole SDK from the build without a word (D18).
      this.reportUndocumented(keyPath, DiagnosticSeverity.error, unknownTargetSubject, scope);
      return false;
    }
    const targetName = this.resolveTargetName(tokens[1] ?? '');
    const isShipped = scope.shippedTargets.includes(targetName);
    if (!scope.enabledTargets.includes(targetName)) {
      // `skip: true` lists the target without generating it, so there is nothing to warn about;
      // its block is still walked, because an unknown key in it is a typo like any other (P1).
      return true;
    }
    this.reportMissingDependencies(keyPath, targetName, scope);
    if (!isShipped) {
      this.reportNotYetHonoured(keyPath, tokens, owner, scope);
    }
    // The block is walked even without a writer: a typo inside it is still a typo (P1, F20).
    return true;
  }

  /**
   * Raises `Config/TargetDependencyMissing` for each target an enabled target is built on that is
   * not enabled itself, whether it is absent or skipped (F20).
   */
  private reportMissingDependencies(
    keyPath: string,
    targetName: string,
    scope: IUnhonouredKeyReportScope,
  ): void {
    for (const dependency of targetDependencies.get(targetName) ?? []) {
      if (!scope.enabledTargets.includes(dependency)) {
        scope.collector.add(
          this.buildDiagnostic(scope.document, keyPath, {
            code: 'Config/TargetDependencyMissing',
            severity: DiagnosticSeverity.error,
            message: `${keyPath} needs the ${dependency} target, which is not enabled.`,
            fix: `Enable targets.${dependency} (remove skip: true), or skip ${keyPath}.`,
          }),
        );
      }
    }
  }

  /**
   * Tells whether a key lies inside a target that has no writer, skipped or enabled: nothing of it
   * is built, so its unhonoured keys raise no `Config/NotYetHonoured` (an enabled target's own
   * Warning is raised on the target name, not here), while its unknown keys are still reported.
   */
  private isInUnshippedTarget(
    tokens: readonly string[],
    scope: IUnhonouredKeyReportScope,
  ): boolean {
    const targetName = this.resolveTargetName(tokens[1] ?? '');
    return (
      tokens[0] === targetsSection &&
      tokens.length > 2 &&
      !scope.shippedTargets.includes(targetName)
    );
  }

  /**
   * Tells whether a key is honoured as written, or as the documented key it stands for (a `node`
   * key as its `typescript` twin, OD-53).
   */
  private isHonoured(tokens: readonly string[], documentedTokens: readonly string[]): boolean {
    const { honouredKeys } = this.rules;
    return this.matchesAny(honouredKeys, tokens) || this.matchesAny(honouredKeys, documentedTokens);
  }

  /**
   * Tells whether a key is honoured as the report judges it: it is an honoured key, or a container
   * above one (`client_settings`, `organization`), so it is never a finding of its own. A key that changes the
   * published OpenAPI spec is honoured too: with no config at hand, whether its target is enabled is not judged.
   *
   * @param keyPath - the key, as written; a `node` target name is read as `typescript`.
   * @returns `true` when the report raises nothing on the key itself, with the `openapi` target enabled.
   */
  isHonouredKey(keyPath: string): boolean {
    const documentedTokens = this.keyOwnershipRegistryService.parseAsDocumented(keyPath);
    return (
      this.isHonoured(this.keyPathService.parse(keyPath), documentedTokens) ||
      this.matchesAny(this.rules.publishedSpecKeys, documentedTokens) ||
      this.isAboveHonouredKey(documentedTokens)
    );
  }

  /** Tells whether a key is a container above an honoured key, and not one that is reported all the same. */
  private isAboveHonouredKey(documentedTokens: readonly string[]): boolean {
    return (
      !this.matchesAny(this.rules.partlyHonouredKeys, documentedTokens) &&
      this.rules.honouredKeys.some((keyPattern) =>
        this.keyPathService.isAncestorOf(keyPattern, documentedTokens),
      )
    );
  }

  /**
   * Tells whether a key is set to the documented default its report waits for: set so, the SDK is
   * what it is with the key unset, so nothing is ignored (M5b task 460, `documentedDefaultKeys`).
   */
  private isSetToDocumentedDefault(
    keyPath: string,
    tokens: readonly string[],
    document: IConfigDocument,
  ): boolean {
    const documentedDefault = this.rules.documentedDefaultKeys.get(keyPath);
    return (
      documentedDefault !== undefined &&
      this.keyPathService.readValue(document.data, tokens) === documentedDefault
    );
  }

  /** Reads a target name as the target it spells: `node` is `typescript` (F21). */
  private resolveTargetName(targetName: string): string {
    return nodeTargetSynonyms[targetName] ?? targetName;
  }

  private reportNotYetHonoured(
    keyPath: string,
    tokens: readonly string[],
    owner: IKeyOwnershipEntry,
    scope: IUnhonouredKeyReportScope,
  ): void {
    if (
      this.isInUnshippedTarget(tokens, scope) ||
      this.isHonouredByOpenApiTarget(tokens, scope) ||
      this.isSetToDocumentedDefault(keyPath, tokens, scope.document)
    ) {
      return;
    }
    const outcome = this.resolveTier(tokens, owner, scope);
    const isCovered = scope.reportedBlocks.some(
      (block) =>
        block.feature === owner.feature &&
        block.severity === outcome.severity &&
        this.isWithin(tokens, block.tokens),
    );
    if (isCovered) {
      return;
    }
    scope.reportedBlocks.push({ tokens, feature: owner.feature, severity: outcome.severity });
    const isOpenApiTargetMissing =
      this.matchesAny(this.rules.publishedSpecKeys, tokens) &&
      !scope.enabledTargets.includes(openapiTarget);
    const finding = isOpenApiTargetMissing
      ? toOpenApiTargetMissingFinding(keyPath, outcome)
      : toNotYetHonouredFinding(keyPath, owner, outcome);
    scope.collector.add(this.buildDiagnostic(scope.document, keyPath, finding));
  }

  /**
   * Tells whether a key that changes the published spec is honoured, because this config generates
   * the `openapi` target that writes that spec (F32, F36).
   */
  private isHonouredByOpenApiTarget(
    tokens: readonly string[],
    scope: IUnhonouredKeyReportScope,
  ): boolean {
    return (
      this.matchesAny(this.rules.publishedSpecKeys, tokens) &&
      scope.enabledTargets.includes(openapiTarget) &&
      scope.shippedTargets.includes(openapiTarget)
    );
  }

  /**
   * Applies F2's tiers, in the order the brief fixes. A key under `targets.<t>` belongs to <t> at
   * any depth, so only <t>'s output can make it an Error; any other key belongs to its feature's
   * targets, or to every generated target when the feature owns none.
   */
  private resolveTier(
    tokens: readonly string[],
    owner: IKeyOwnershipEntry,
    scope: IUnhonouredKeyReportScope,
  ): INotYetHonouredOutcome {
    const targetOwner = tokens[0] === targetsSection ? this.resolveTargetName(tokens[1] ?? '') : '';
    const ownerTargets =
      targetOwner === ''
        ? this.keyOwnershipRegistryService.listTargetsOwnedBy(owner.feature)
        : [targetOwner];
    if (
      ownerTargets.length > 0 &&
      !ownerTargets.some((target) => scope.shippedTargets.includes(target))
    ) {
      return resolveNoWriterTier(ownerTargets);
    }
    return (
      this.resolveRuleTier(tokens) ??
      resolveOutputEffectTier(
        scope.generatedTargets.filter((target) => targetOwner === '' || target === targetOwner),
      )
    );
  }

  /** Applies the keys-by-pattern tiers: a published-spec key is a Note, a D22 key a Warning. */
  private resolveRuleTier(tokens: readonly string[]): INotYetHonouredOutcome | null {
    if (this.matchesAny(this.rules.publishedSpecKeys, tokens)) {
      return {
        severity: DiagnosticSeverity.note,
        reason: 'it changes the published OpenAPI spec, not the SDK',
      };
    }
    if (this.matchesAny(this.rules.undocumentedEffectKeys, tokens)) {
      return {
        severity: DiagnosticSeverity.warning,
        reason: 'Stainless never documented its effect, so the build continues',
      };
    }
    return null;
  }

  /**
   * Applies F2's tiers to a spec extension that is not honoured yet. Unlike a config key, an
   * extension names no target: a feature that owns one (F23's Go, F29's Terraform) has its extension
   * judged by whether that target is enabled at all, and, as a config key is, by whether this run
   * generates it (`build --target`, R41).
   *
   * @param feature - the feature that owns the extension, for example `F29`.
   * @param enabledTargets - the targets the config enables.
   * @param generatedTargets - the enabled targets that are shipped.
   * @param verdictTargets - the generated targets this run builds (`listGeneratedTargets` with the
   *   `--target` selection): the only output an Error may name.
   * @returns a Note when the owner's target is not enabled, a Warning when it is enabled but has no
   *   writer, a Note when this run does not build it, otherwise the tier the extension's output
   *   effect sets: an Error when a target is built, else a Note.
   */
  resolveExtensionTier(
    feature: string,
    enabledTargets: readonly string[],
    generatedTargets: readonly string[],
    verdictTargets: readonly string[],
  ): INotYetHonouredOutcome {
    return resolveOwnedExtensionTier(
      this.keyOwnershipRegistryService.listTargetsOwnedBy(feature),
      enabledTargets,
      generatedTargets,
      verdictTargets,
    );
  }

  private reportUndocumented(
    keyPath: string,
    severity: DiagnosticSeverity,
    subject: string,
    scope: IUnhonouredKeyReportScope,
  ): void {
    const suggestion =
      this.keyOwnershipRegistryService.nearestDocumentedKey(keyPath) ??
      this.keyOwnershipRegistryService.findDocumentedOptionsPlacement(keyPath);
    scope.collector.add(
      this.buildDiagnostic(scope.document, keyPath, {
        code: 'Config/UndocumentedKey',
        severity,
        message: `${keyPath} is not ${subject}.`,
        fix: suggestion === null ? null : `Did you mean ${suggestion}?`,
      }),
    );
  }

  /**
   * Completes a finding with its config location and, for a key inside one target's block, that
   * target.
   */
  private buildDiagnostic(
    document: IConfigDocument,
    keyPath: string,
    finding: IUnhonouredKeyFinding,
  ): IDiagnostic {
    const [section, targetName] = this.keyPathService.parse(keyPath);
    return {
      ...finding,
      location: { spec: null, config: document.positions.positionOf(keyPath), surface: null },
      target: section === targetsSection && targetName !== undefined ? targetName : null,
    };
  }

  /** Tells whether a key matches one of a rules list's patterns. */
  private matchesAny(keyPatterns: readonly string[], tokens: readonly string[]): boolean {
    return keyPatterns.some((keyPattern) => this.keyPathService.matches(keyPattern, tokens));
  }

  private isWithin(tokens: readonly string[], ancestorTokens: readonly string[]): boolean {
    return (
      tokens.length > ancestorTokens.length &&
      ancestorTokens.every((token, position) => tokens[position] === token)
    );
  }
}
