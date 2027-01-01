import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import { SurfaceDifferenceClass } from './enums/surface-difference-class.enum.js';
import type { IClassifiedSurfaceDifference } from './interfaces/i-classified-surface-difference.js';
import type { IConfigInputMeasurement } from './interfaces/i-config-input-measurement.js';
import type { ISpecComponentSchemas } from './interfaces/i-spec-component-schemas.js';
import type { ISurfaceClassificationRule } from './interfaces/i-surface-classification-rule.js';
import type { ITypescriptParityInput } from './interfaces/i-typescript-parity-input.js';
import { surfaceClassificationRules } from './anthropic-0.85.0/surface-classification.js';
import { retargetClientNamespace } from './retarget-surface-rules.js';
import { overlayCustomCode } from './typescript-parity-run.js';
import { phase3Owner, repositoryRoot } from './parity-run-support.js';
import { extractWithLayout } from './surface-diff-runner.js';
import {
  classifySurfaceDifferences,
  indexDeclarationsByPath,
  listExportedNames,
} from './surface-classifier.js';
import { diffSurfaces } from './surface-diff.js';
import { findApiMdNamesWithoutComponent } from './surface-runner.js';
import { listUndeclaredComponentCopies } from './undeclared-component-copies.js';

/**
 * The rules of the Anthropic 0.85.0 rationale table that class a difference a config input: what only
 * a real Stainless config could give. Task 640 holds each to 0 rows on a pin that has one.
 */
const anthropicConfigInputRules = surfaceClassificationRules.filter(
  ({ differenceClass }) => differenceClass === SurfaceDifferenceClass.configInput,
);

/**
 * The config-input rules read for a pin's client namespace, so each rule that names `Anthropic.*`
 * symbols can match that SDK's.
 *
 * @param clientNamespace - the pin's client namespace, for example `Hypeman`.
 * @returns the rules, in table order.
 */
export function listConfigInputRules(clientNamespace: string): ISurfaceClassificationRule[] {
  return retargetClientNamespace(anthropicConfigInputRules, clientNamespace);
}

/** The rule ids, for a spec that names a rule before it has a pin. */
export const configInputRuleIds: readonly string[] = anthropicConfigInputRules.map(({ id }) => id);

/**
 * The client namespace of each TypeScript tier A pin whose build is measured, which its `src/index.ts`
 * exports as the client class. A pin whose build is refused has none: it is not measured.
 */
export const typescriptClientNamespaces: ReadonlyMap<string, string> = new Map([
  ['hypeman-ts-22f83f9d', 'Hypeman'],
  ['isaacus-typescript-3c85fd30', 'Isaacus'],
]);

/** The owner of the not-applicable config-input rules (`notApplicableConfigInputRules`). */
export const notApplicableConfigInputRulesOwner = phase3Owner;

/**
 * Why phase 3 owns the not-applicable config-input rules: by user decision (2026-12-06, closing
 * triage B-9a), the 1021-row pass condition is judged only on the rules a real config can trigger.
 */
export const notApplicableConfigInputRulesReason =
  "Only Anthropic's private config can trigger them; re-owned to phase 3 by user decision (2026-12-06, closing triage B-9a), which judges the 1021 config-input rows' pass condition only on the rules a real config can trigger.";

/**
 * The rules that name something only the Anthropic SDK has, so no other SDK's surface can give them a
 * row even with the client namespace retargeted: each is reported "not applicable", not "0", and is
 * owned by phase 3 (`notApplicableConfigInputRulesOwner`, `notApplicableConfigInputRulesReason`).
 * The others take a cause-based condition (the real config's names, the undeclared-component copies
 * and holders, the path reading) or a name no SDK owns, so they apply to any pin; on every
 * TypeScript tier A pin they match no row (task 640, and H5 on 2026-12-06), so the pass condition is
 * met on them.
 */
export const notApplicableConfigInputRules: ReadonlyMap<string, string> = new Map([
  [
    'completions-without-heading',
    "names Anthropic's completions resource and its HUMAN_PROMPT and AI_PROMPT constants",
  ],
  [
    'response-model-name-uses',
    "names Anthropic's Files and message batches response types (DeletedFile, FileMetadata, DeletedMessageBatch)",
  ],
  [
    'api-md-name-uses',
    "names Anthropic's MessageBatchResult, BetaRawMessageDeltaEvent and BetaContextManagementResponse",
  ],
  [
    'response-model-names',
    'names the methods beta.files.delete, retrieveMetadata and upload and messages.batches.delete',
  ],
  [
    'messages-create-overloads',
    'needs a messages.create method (Anthropic.Messages#create), which no other SDK has',
  ],
  [
    'undeclared-component-types',
    'its Anthropic component name shapes, and its Beta twin alternative needs a row of one of them',
  ],
  [
    'undeclared-component-reference-types',
    "names Anthropic's digit-underscore tool components (CodeExecutionTool, WebFetchTool, ...)",
  ],
]);

/**
 * Reads a pinned spec's schema component names.
 *
 * @param specPath - the pinned spec (YAML).
 * @returns the names; none when the spec declares no schema components.
 * @throws Error when the document's `components` or `schemas` is not a mapping.
 */
function readSpecComponentNames(specPath: string): string[] {
  const spec: unknown = parse(readFileSync(specPath, 'utf8'));
  if (!isSpecComponentSchemas(spec)) {
    throw new Error(`${specPath} has a components or schemas entry that is not a mapping.`);
  }
  return Object.keys(spec.components?.schemas ?? {});
}

/**
 * Says whether a parsed spec's `components.schemas`, where given, is a mapping.
 *
 * @param value - the parsed document.
 * @returns `true` for a document whose `components` and `schemas` entries are mappings or absent.
 */
function isSpecComponentSchemas(value: unknown): value is ISpecComponentSchemas {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const components: unknown = 'components' in value ? value.components : undefined;
  if (components === undefined) {
    return true;
  }
  if (typeof components !== 'object' || components === null) {
    return false;
  }
  const schemas: unknown = 'schemas' in components ? components.schemas : undefined;
  return schemas === undefined || (typeof schemas === 'object' && schemas !== null);
}

/**
 * Finds the directory of a pin's baseline SDK, which must be one whole pinned tree: the surface is
 * read from its `src/index.ts` and its `api.md`, as the pin's SDK repository holds them.
 *
 * @param input - the pin's parity inputs.
 * @returns the tree's absolute path.
 * @throws Error when the baseline is assembled from several trees or only some of a tree's entries.
 */
function requireWholeTreeBaseline(input: ITypescriptParityInput): string {
  const [source] = input.baselineSources;
  if (input.baselineSources.length !== 1 || source === undefined || source.entries.length > 0) {
    throw new Error(`${input.fixtureId}'s baseline is assembled, not one whole pinned tree.`);
  }
  return join(repositoryRoot, source.directory);
}

/**
 * Measures the config-input rules on one real-config pin whose new SDK was written: its check 2
 * surface diff (the new SDK carrying the baseline's custom code, as `adopt` keeps it), classed by
 * each config-input rule alone against the pin's own `api.md` and spec.
 *
 * @param input - the pin's parity inputs.
 * @param headDirectory - the new SDK built from the pin's real config; the baseline's custom code is
 *   laid over it.
 * @param specPath - the pin's pinned spec.
 * @param rules - the config-input rules read for the pin's client namespace.
 * @returns the diff's size and each rule's matched rows.
 */
export function measureConfigInputRules(
  input: ITypescriptParityInput,
  headDirectory: string,
  specPath: string,
  rules: readonly ISurfaceClassificationRule[],
): IConfigInputMeasurement {
  const baselineDirectory = requireWholeTreeBaseline(input);
  overlayCustomCode(baselineDirectory, headDirectory);
  const reference = extractWithLayout(
    join(baselineDirectory, 'src/index.ts'),
    join(baselineDirectory, 'src'),
  );
  const generated = extractWithLayout(
    join(headDirectory, 'src/index.ts'),
    join(headDirectory, 'src'),
  );
  const differences = diffSurfaces(reference, generated);
  const namesWithoutComponent = findApiMdNamesWithoutComponent(
    readFileSync(join(baselineDirectory, 'api.md'), 'utf8'),
    readSpecComponentNames(specPath),
  );
  const context = {
    namesWithoutComponent,
    generatedNames: listExportedNames(generated),
    undeclaredComponentCopies: listUndeclaredComponentCopies(differences, namesWithoutComponent),
    declarationsByPath: {
      reference: indexDeclarationsByPath(reference),
      generated: indexDeclarationsByPath(generated),
    },
  };
  const matchedRowsByRule = new Map<string, readonly IClassifiedSurfaceDifference[]>(
    rules.map((rule) => [
      rule.id,
      classifySurfaceDifferences(differences, [rule], context).filter(
        ({ ruleId }) => ruleId !== null,
      ),
    ]),
  );
  return { differenceCount: differences.length, matchedRowsByRule };
}
