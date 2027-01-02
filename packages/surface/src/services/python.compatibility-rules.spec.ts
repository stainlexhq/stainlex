import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import type { IToolchain } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { pythonGoldenInterpreterVersion } from '../constants/python-golden-interpreter.constant.js';
import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { IBreakingClassification } from '../interfaces/i-breaking-classification.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import { BreakingClassifierService } from './breaking-classifier.service.js';
import { PythonCompatibilityRules } from './python.compatibility-rules.js';
import { PythonSurfaceReader } from './python.surface-reader.js';
import { RecordingProcessRunner } from './recording-process-runner.spec-support.js';
import { SurfaceDiffService } from './surface-diff.service.js';

const fixtures = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'surface',
  'python',
);

/**
 * Finds the uv-managed CPython the surface goldens use (ON-31).
 *
 * @returns the interpreter's path.
 * @throws Error naming the uv command when that Python is not installed.
 */
function findGoldenInterpreter(): string {
  const found = spawnSync('uv', ['python', 'find', pythonGoldenInterpreterVersion, '--offline'], {
    encoding: 'utf8',
  });
  if (found.status !== 0) {
    throw new Error(
      `CPython ${pythonGoldenInterpreterVersion} is not installed. Run \`uv python install ${pythonGoldenInterpreterVersion}\` once (it needs the network).`,
    );
  }
  return found.stdout.trim();
}

const pythonExecutable = findGoldenInterpreter();
const toolchain: IToolchain = { resolve: () => pythonExecutable };
const reader = new PythonSurfaceReader(toolchain, new RecordingProcessRunner());
const classifier = new BreakingClassifierService(new SurfaceDiffService(), [
  new PythonCompatibilityRules(),
]);

/**
 * Reads two fixture SDKs with one interpreter and classifies the head against the base.
 *
 * @param baseFixture - the base's directory name.
 * @param headFixture - the head's.
 * @returns the classification.
 */
async function classifyFixtures(
  baseFixture: string,
  headFixture: string,
): Promise<IBreakingClassification> {
  return classifier.classify(
    await reader.read(join(fixtures, baseFixture)),
    await reader.read(join(fixtures, headFixture)),
  );
}

/**
 * Finds the verdict of the change at one path.
 *
 * @param classification - a classification.
 * @param path - the symbol's path.
 * @returns its verdict, or `undefined` when no change has that path.
 */
function verdictAt(
  classification: IBreakingClassification,
  path: string,
): CompatibilityVerdict | undefined {
  return classification.changes.find(({ change }) => change.path === path)?.verdict;
}

describe('PythonCompatibilityRules on an added property', () => {
  const symbol = (path: string, kind: SurfaceSymbolKind): ISurfaceSymbol => ({
    path,
    kind,
    typeText: '',
    isOptional: false,
    isNullable: false,
    parameters: [],
    returnTypeText: null,
    isTypeOnly: false,
    isProtected: false,
    owner: null,
    position: null,
  });
  const client = symbol('Library', SurfaceSymbolKind.class);
  const reviews: ISurfaceSymbol = {
    ...symbol('Library#reviews', SurfaceSymbolKind.property),
    owner: { declaration: 'Library', path: 'Library' },
  };
  const listReviews = symbol('Library.reviews.list', SurfaceSymbolKind.method);
  const classify = (base: ISurfaceSymbol[], head: ISurfaceSymbol[]): IBreakingClassification =>
    classifier.classify({ target: 'python', symbols: base }, { target: 'python', symbols: head });

  it('judges a resource added to the client additive, and its removal breaking', () => {
    const withResource = [client, reviews, listReviews];

    expect(classify([client], withResource).isBreaking).toBe(false);
    expect(verdictAt(classify(withResource, [client]), 'Library#reviews')).toBe(
      CompatibilityVerdict.breaking,
    );
  });

  it('judges a parameter that takes any value now additive, and a return type that became Any breaking', () => {
    const method = (typeText: string): ISurfaceSymbol => ({
      ...symbol('Library#dump', SurfaceSymbolKind.method),
      typeText,
      returnTypeText: typeText.split(' -> ')[1] ?? '',
    });
    const before = [method('(*, context: Dict[str, str] | None = ...) -> str')];

    expect(
      verdictAt(
        classify(before, [method('(*, context: Any | None = ...) -> str')]),
        'Library#dump',
      ),
    ).toBe(CompatibilityVerdict.additive);
    expect(
      verdictAt(
        classify(before, [method('(*, context: Dict[str, str] | None = ...) -> Any')]),
        'Library#dump',
      ),
    ).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a required property that holds no resource breaking where no position is recorded', () => {
    expect(verdictAt(classify([client], [client, reviews]), 'Library#reviews')).toBe(
      CompatibilityVerdict.breaking,
    );
  });
});

describe('PythonCompatibilityRules on a one-function pair', () => {
  it('judges (a, b) to (a, *, b) breaking: only the `*` marker shows it', async () => {
    const classification = await classifyFixtures('signature-plain', 'signature-keyword-only');

    expect(verdictAt(classification, 'f')).toBe(CompatibilityVerdict.breaking);
  });

  it('judges (a, b) to (a, b, /) breaking: only the `/` marker shows it', async () => {
    const classification = await classifyFixtures('signature-plain', 'signature-positional-only');

    expect(verdictAt(classification, 'f')).toBe(CompatibilityVerdict.breaking);
  });
});

describe('PythonCompatibilityRules on the compat-rules pair', () => {
  let classification: IBreakingClassification;

  beforeAll(async () => {
    classification = await classifyFixtures('compat-rules-base', 'compat-rules-head');
  });

  it('judges a renamed keyword breaking', () => {
    expect(verdictAt(classification, 'rename_keyword')).toBe(CompatibilityVerdict.breaking);
  });

  it('judges an optional keyword additive and a required one breaking', () => {
    expect(verdictAt(classification, 'add_optional_keyword')).toBe(CompatibilityVerdict.additive);
    expect(verdictAt(classification, 'add_required_keyword')).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a renamed positional-only parameter neutral and a removed parameter breaking', () => {
    expect(verdictAt(classification, 'rename_positional_only')).toBe(CompatibilityVerdict.neutral);
    expect(verdictAt(classification, 'remove_parameter')).toBe(CompatibilityVerdict.breaking);
  });

  it('judges NotRequired made Required breaking, and Required made NotRequired too (ON-29)', () => {
    expect(verdictAt(classification, 'Options#stream')).toBe(CompatibilityVerdict.breaking);
    expect(verdictAt(classification, 'Strict#flag')).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a removed Literal member breaking, and an added one by position: additive in a request, breaking where none is recorded', () => {
    expect(verdictAt(classification, 'Shrink')).toBe(CompatibilityVerdict.breaking);
    expect(verdictAt(classification, 'Grow')).toBe(CompatibilityVerdict.additive);
    expect(verdictAt(classification, 'Widen')).toBe(CompatibilityVerdict.breaking);
  });

  it('judges a removed overload breaking, an added one additive, a reorder breaking', () => {
    expect(verdictAt(classification, 'remove_overload')).toBe(CompatibilityVerdict.breaking);
    expect(verdictAt(classification, 'add_overload')).toBe(CompatibilityVerdict.additive);
    expect(verdictAt(classification, 'reorder_overloads')).toBe(CompatibilityVerdict.breaking);
  });

  it('judges an untyped parameter made typed breaking (ON-29: an empty type text is an alternative-less type)', () => {
    expect(verdictAt(classification, 'add_annotation')).toBe(CompatibilityVerdict.breaking);
  });

  it('sees no change when only an overload implementation is annotated', () => {
    expect(verdictAt(classification, 'annotate_implementation')).toBeUndefined();
  });

  it('leaves every untouched symbol out of the changes', () => {
    expect(classification.isBreaking).toBe(true);
    expect(classification.changes.map(({ change }) => change.path)).not.toContain('Options');
  });
});
