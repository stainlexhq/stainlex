import { targetsSection } from '../constants/config-sections.constant.js';
import { nodeTargetSynonyms } from '../constants/node-target-synonyms.constant.js';
import { KeyOrigin } from '../enums/key-origin.enum.js';
import type { IFeatureKeyOwnership } from '../interfaces/i-feature-key-ownership.js';
import type { IKeyOwnershipEntry } from '../interfaces/i-key-ownership-entry.js';
import type { KeyPathService } from './key-path.service.js';

/** How far a misspelling may be from a documented key and still be suggested (brief, F2 acceptance 3). */
const maximumSuggestionDistance = 3;

/**
 * Answers which feature owns a `stainless.yml` key, and which documented key a typo was meant to be.
 *
 * @remarks
 * Built from the generated key-ownership constant, whose single source is the `stainless_keys`
 * front-matter of the feature pages, so the wiki and the code can never disagree about an owner.
 */
export class KeyOwnershipRegistryService {
  private readonly entries: readonly IKeyOwnershipEntry[];

  /**
   * @param keyOwnership - the generated table, one row per feature.
   * @param keyPathService - reads key paths and matches them against patterns.
   */
  constructor(
    keyOwnership: readonly IFeatureKeyOwnership[],
    private readonly keyPathService: KeyPathService,
  ) {
    this.entries = keyOwnership.flatMap(({ feature, phase, keyPatterns, stainlexKeyPatterns }) => [
      ...keyPatterns.map((keyPattern) => ({
        keyPattern,
        feature,
        phase,
        origin: KeyOrigin.stainless,
      })),
      ...(stainlexKeyPatterns ?? []).map((keyPattern) => ({
        keyPattern,
        feature,
        phase,
        origin: KeyOrigin.stainlex,
      })),
    ]);
  }

  /**
   * Finds the feature that owns a key.
   *
   * @param keyPath - the key, as `IKeyPositionIndex` writes it.
   * @returns the owning entry, or `null` for an undocumented key.
   * @remarks
   * - When several patterns match, the most specific wins: the one with the most literal tokens,
   *   so `resources.$shared` belongs to F7 rather than to F6's `resources.*`. A tie goes to the
   *   earlier entry, which keeps the answer deterministic.
   * - A target name with no pattern of its own belongs to the feature owning any key beneath it
   *   (ruling R4). A name nothing documents stays unowned, which makes it an unknown target.
   */
  ownerOf(keyPath: string): IKeyOwnershipEntry | null {
    const tokens = this.parseAsDocumented(keyPath);
    return this.resolveMostSpecificOwner(tokens) ?? this.resolveTargetOwner(tokens);
  }

  /**
   * Tells whether Stainless defines a key or only stainlex does.
   *
   * @param keyPath - the key, as `IKeyPositionIndex` writes it.
   * @returns the owning entry's origin, or `null` for an undocumented key.
   */
  findOrigin(keyPath: string): KeyOrigin | null {
    return this.ownerOf(keyPath)?.origin ?? null;
  }

  /**
   * Suggests the documented key a misspelt one was probably meant to be.
   *
   * @param keyPath - the undocumented key.
   * @returns the documented sibling (same parent, same depth) with the smallest Levenshtein
   *   distance, at most three edits away, or `null` when none is that close. Ties go to the name
   *   that sorts first, so the suggestion is deterministic.
   */
  nearestDocumentedKey(keyPath: string): string | null {
    const tokens = this.keyPathService.parse(keyPath);
    const parentTokens = tokens.slice(0, -1);
    const nearest = this.findNearestName(
      tokens.at(-1) ?? '',
      this.listSiblingNames(this.parseAsDocumented(keyPath).slice(0, -1)),
    );
    return nearest === null ? null : this.keyPathService.format([...parentTokens, nearest]);
  }

  /**
   * Finds the documented `options` placement of a target key written directly under its target.
   *
   * @param keyPath - the undocumented key, for example `targets.go.enable_v2`.
   * @returns `targets.<target>.options.<name>` when that key is documented, or `null` when the key
   *   is not one level under a target or its `options` placement is not documented.
   */
  findDocumentedOptionsPlacement(keyPath: string): string | null {
    const tokens = this.keyPathService.parse(keyPath);
    const [section, targetName, optionName] = tokens;
    if (tokens.length !== 3 || section !== targetsSection || optionName === undefined) {
      return null;
    }
    const optionsPlacement = this.keyPathService.format([
      section,
      targetName ?? '',
      'options',
      optionName,
    ]);
    return this.ownerOf(optionsPlacement) === null ? null : optionsPlacement;
  }

  /**
   * Suggests which of some documented names a misspelt one was probably meant to be.
   *
   * @param misspeltName - the name nothing documents.
   * @param documentedNames - the names that are documented.
   * @returns the one with the smallest Levenshtein distance, at most three edits away, or `null`
   *   when none is that close. Ties go to the name that sorts first, so the suggestion is
   *   deterministic.
   * @remarks
   * Shared with the spec's extension names, which are documented but never registered as
   * `stainless.yml` keys, so `nearestDocumentedKey` cannot see them.
   */
  findNearestName(misspeltName: string, documentedNames: readonly string[]): string | null {
    const ranked = documentedNames
      .map((name) => ({ name, distance: this.measureEditDistance(misspeltName, name) }))
      .filter(({ distance }) => distance <= maximumSuggestionDistance)
      .sort((left, right) => {
        if (left.distance !== right.distance) {
          return left.distance - right.distance;
        }
        return left.name < right.name ? -1 : 1;
      });
    return ranked[0]?.name ?? null;
  }

  /**
   * Lists the target names a feature owns, which is what makes it a target feature.
   *
   * @param feature - a feature id, for example `F21`.
   * @returns the names of the `targets.<name>` keys it owns, in table order; empty for a feature
   *   that is not a target.
   */
  listTargetsOwnedBy(feature: string): readonly string[] {
    return this.entries
      .filter((entry) => entry.feature === feature)
      .map((entry) => this.keyPathService.toPatternTokens(entry.keyPattern))
      .filter((tokens) => tokens.length === 2 && tokens[0] === targetsSection)
      .map((tokens) => tokens[1] ?? '')
      .filter((name) => !this.keyPathService.isWildcard(name));
  }

  /**
   * Tells whether any documented key lies beneath a key, so the key is a container worth walking
   * into rather than a leaf or a free-form map.
   *
   * @param keyPath - the key.
   * @returns `true` when some pattern names a descendant of it.
   */
  hasDocumentedDescendants(keyPath: string): boolean {
    const tokens = this.parseAsDocumented(keyPath);
    return this.entries.some((entry) => this.keyPathService.isAncestorOf(entry.keyPattern, tokens));
  }

  /**
   * Parses a key path as the documented key it stands for: under `targets`, a synonym's name is
   * read as the target it spells, `node` as `typescript` (`nodeTargetSynonyms`, F21, ruling OD-53),
   * so every key documented under that target is documented under its synonym too.
   *
   * @param keyPath - the key, as written.
   * @returns its tokens, with the target name resolved.
   */
  parseAsDocumented(keyPath: string): readonly string[] {
    const tokens = this.keyPathService.parse(keyPath);
    const [section, targetName] = tokens;
    if (section !== targetsSection || targetName === undefined) {
      return tokens;
    }
    return [section, nodeTargetSynonyms[targetName] ?? targetName, ...tokens.slice(2)];
  }

  private resolveMostSpecificOwner(tokens: readonly string[]): IKeyOwnershipEntry | null {
    let owner: IKeyOwnershipEntry | null = null;
    let ownerLiteralCount = -1;
    for (const entry of this.entries) {
      const literalCount = this.countLiteralTokens(entry.keyPattern);
      if (
        literalCount > ownerLiteralCount &&
        this.keyPathService.matches(entry.keyPattern, tokens)
      ) {
        owner = entry;
        ownerLiteralCount = literalCount;
      }
    }
    return owner;
  }

  private resolveTargetOwner(tokens: readonly string[]): IKeyOwnershipEntry | null {
    const [section, targetName] = tokens;
    if (tokens.length !== 2 || section !== targetsSection || targetName === undefined) {
      return null;
    }
    const owningEntry = this.entries.find((entry) => {
      const patternTokens = this.keyPathService.toPatternTokens(entry.keyPattern);
      return patternTokens[0] === targetsSection && patternTokens[1] === targetName;
    });
    return owningEntry === undefined
      ? null
      : {
          keyPattern: `${targetsSection}.${targetName}`,
          feature: owningEntry.feature,
          phase: owningEntry.phase,
          origin: owningEntry.origin,
        };
  }

  /**
   * Collects the documented names directly under a parent: the literal pattern token that follows
   * wherever a pattern's start matches the parent.
   */
  private listSiblingNames(parentTokens: readonly string[]): readonly string[] {
    const names = new Set<string>();
    for (const entry of this.entries) {
      const patternTokens = this.keyPathService.toPatternTokens(entry.keyPattern);
      const consumed = this.keyPathService.consumePath(patternTokens, parentTokens);
      const name = consumed === null ? undefined : patternTokens[consumed];
      if (name !== undefined && !this.keyPathService.isWildcard(name)) {
        names.add(name);
      }
    }
    return [...names];
  }

  private countLiteralTokens(keyPattern: string): number {
    return this.keyPathService
      .toPatternTokens(keyPattern)
      .filter((token) => !this.keyPathService.isWildcard(token)).length;
  }

  /** Levenshtein distance: the fewest single-character insertions, deletions or substitutions. */
  private measureEditDistance(source: string, target: string): number {
    let previousRow = Array.from({ length: target.length + 1 }, (_, column) => column);
    for (let row = 1; row <= source.length; row += 1) {
      const currentRow = [row];
      for (let column = 1; column <= target.length; column += 1) {
        const substitutionCost = source[row - 1] === target[column - 1] ? 0 : 1;
        currentRow.push(
          Math.min(
            (previousRow[column] ?? 0) + 1,
            (currentRow[column - 1] ?? 0) + 1,
            (previousRow[column - 1] ?? 0) + substitutionCost,
          ),
        );
      }
      previousRow = currentRow;
    }
    return previousRow[target.length] ?? 0;
  }
}
