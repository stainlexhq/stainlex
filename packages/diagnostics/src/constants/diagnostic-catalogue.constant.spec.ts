import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { IDiagnosticDefinition } from '../interfaces/i-diagnostic-definition.js';
import { DiagnosticSeverity } from '../enums/diagnostic-severity.enum.js';
import { diagnosticCatalogue, severityRank } from './diagnostic-catalogue.constant.js';
import { stainlessDiagnostics } from './stainless-diagnostics.constant.js';

/** Looks one code up in the catalogue. */
function definitionOf(code: string): IDiagnosticDefinition | undefined {
  return diagnosticCatalogue.find((definition) => definition.code === code);
}

/** The catalogue with each code's meaning left out, for the specs that pin a code's severities and owner only. */
const definitionsWithoutMeanings = diagnosticCatalogue.map(
  ({ code, allowedSeverities, owner }) => ({
    code,
    allowedSeverities,
    owner,
  }),
);

describe('diagnosticCatalogue', () => {
  it('holds 218 Stainless codes and every F4 stainlex-only code, each once', () => {
    const wikiTable = readFileSync(
      new URL('../../../../wiki/02-spec/f04-diagnostics.md', import.meta.url),
      'utf8',
    );
    const stainlexOnlySection = wikiTable
      .slice(wikiTable.indexOf('### Stainlex-only codes'))
      .replace(/\*\*Out of scope\*\*[\s\S]*/, '');
    const stainlexOnlyCodes = stainlexOnlySection.match(/^\| `[^`]+`/gm) ?? [];

    expect(stainlessDiagnostics).toHaveLength(218);
    expect(stainlexOnlyCodes.length).toBeGreaterThan(0);
    expect(diagnosticCatalogue).toHaveLength(218 + stainlexOnlyCodes.length);
    expect(new Set(diagnosticCatalogue.map((definition) => definition.code)).size).toBe(
      diagnosticCatalogue.length,
    );
  });

  it('gives every code a non-empty meaning', () => {
    const blank = diagnosticCatalogue.filter((definition) => definition.meaning.trim() === '');

    expect(blank.map(({ code }) => code)).toEqual([]);
  });

  it('FormatterCommandError is fatal-only, as the Stainless catalogue says', () => {
    expect(definitionOf('FormatterCommandError')?.allowedSeverities).toEqual([
      DiagnosticSeverity.fatal,
    ]);
  });

  it('UserGeneratedFatalError is fatal-only', () => {
    expect(definitionOf('UserGeneratedFatalError')?.allowedSeverities).toEqual([
      DiagnosticSeverity.fatal,
    ]);
  });

  it('Config/NotYetHonoured allows note, warning and error', () => {
    expect(definitionOf('Config/NotYetHonoured')?.allowedSeverities).toEqual([
      DiagnosticSeverity.note,
      DiagnosticSeverity.warning,
      DiagnosticSeverity.error,
    ]);
  });

  it('OAS/NotValid allows error and warning (D28)', () => {
    expect(definitionOf('OAS/NotValid')?.allowedSeverities).toEqual([
      DiagnosticSeverity.warning,
      DiagnosticSeverity.error,
    ]);
  });

  it('OAS/ReferenceNotFound allows error and warning (D240)', () => {
    expect(definitionOf('OAS/ReferenceNotFound')?.allowedSeverities).toEqual([
      DiagnosticSeverity.warning,
      DiagnosticSeverity.error,
    ]);
  });

  it('Model/Recommended is a note owned by F7', () => {
    expect(definitionOf('Model/Recommended')).toMatchObject({
      code: 'Model/Recommended',
      allowedSeverities: [DiagnosticSeverity.note],
      owner: 'F7',
    });
  });

  it('Migration/ExportIncomplete is an error or a warning owned by F4', () => {
    expect(definitionOf('Migration/ExportIncomplete')).toMatchObject({
      code: 'Migration/ExportIncomplete',
      allowedSeverities: [DiagnosticSeverity.warning, DiagnosticSeverity.error],
      owner: 'F4',
    });
  });

  it('Adoption/HostedReferenceInCustomCode is an error owned by F4', () => {
    expect(definitionOf('Adoption/HostedReferenceInCustomCode')).toMatchObject({
      code: 'Adoption/HostedReferenceInCustomCode',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F4',
    });
  });

  it('lists each code once', () => {
    const codes = diagnosticCatalogue.map((definition) => definition.code);

    expect(new Set(codes).size).toBe(codes.length);
  });

  it('allows at least one severity for every code', () => {
    for (const definition of diagnosticCatalogue) {
      expect(definition.allowedSeverities.length).toBeGreaterThan(0);
    }
  });

  it('catalogues OAS/DuplicateKey as an F1 error', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'OAS/DuplicateKey',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F1',
    });
  });

  it('catalogues OAS/NotValid as an F1 error that may also be a warning (D28: no info.version)', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'OAS/NotValid',
      allowedSeverities: [DiagnosticSeverity.warning, DiagnosticSeverity.error],
      owner: 'F1',
    });
  });

  it('catalogues Status/EmergencyConflict at Error, owner F50', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Status/EmergencyConflict',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F50',
    });
  });

  it('catalogues Monitor/CheckFileInvalid at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/CheckFileInvalid',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/RunscopeRequestFailed at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/RunscopeRequestFailed',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/RunscopeTokenMissing at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/RunscopeTokenMissing',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/GenerateMethodSkipped at Warning, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/GenerateMethodSkipped',
      allowedSeverities: [DiagnosticSeverity.warning],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/ReportFileUnwritable at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/ReportFileUnwritable',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/EnvironmentUnknown at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/EnvironmentUnknown',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/InitParameterIdCollision at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/InitParameterIdCollision',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/BundleScriptUnsupported at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/BundleScriptUnsupported',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/BundleTooLarge at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/BundleTooLarge',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/BundleRuntimeMissing at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/BundleRuntimeMissing',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/QuorumUnavailable at Warning, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/QuorumUnavailable',
      allowedSeverities: [DiagnosticSeverity.warning],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/LiteralSecret at Warning and Error (Error when monitor bundle refuses it), owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/LiteralSecret',
      allowedSeverities: [DiagnosticSeverity.warning, DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/RunLeaseHeld at Warning, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/RunLeaseHeld',
      allowedSeverities: [DiagnosticSeverity.warning],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/StateConflict at Warning, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/StateConflict',
      allowedSeverities: [DiagnosticSeverity.warning],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/StateUnwritable at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/StateUnwritable',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });
  it('catalogues Monitor/DenoPlatformUnsupported at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/DenoPlatformUnsupported',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/DenoDownloadMismatch at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/DenoDownloadMismatch',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/DenoLibraryMismatch at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/DenoLibraryMismatch',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it('catalogues Monitor/DenoSetupFailed at Error, owner F48', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Monitor/DenoSetupFailed',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F48',
    });
  });

  it.each([
    ['Import/AmbiguousSource', DiagnosticSeverity.fatal, 'F46'],
    ['Import/UnsupportedSourceFormat', DiagnosticSeverity.fatal, 'F46'],
    ['Import/SpecNotLocal', DiagnosticSeverity.error, 'F46'],
    ['Import/MultipleApis', DiagnosticSeverity.error, 'F46'],
    ['Import/MissingValue', DiagnosticSeverity.error, 'F46'],
    ['Import/UntranslatableOverlay', DiagnosticSeverity.error, 'F46'],
    ['Import/NoEquivalent', DiagnosticSeverity.warning, 'F46'],
    ['Import/PartialMapping', DiagnosticSeverity.warning, 'F46'],
    ['Import/Guessed', DiagnosticSeverity.note, 'F46'],
    ['Import/NotImported', DiagnosticSeverity.note, 'F46'],
    ['Import/ForeignAnnotationsUnread', DiagnosticSeverity.note, 'F8'],
  ])('catalogues %s at %s, owner %s (M19 design appendix §6.2)', (code, severity, owner) => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code,
      allowedSeverities: [severity],
      owner,
    });
  });

  it.each([
    ['CLI/CommandNameCollision', DiagnosticSeverity.error],
    ['CLI/GoModuleUnresolved', DiagnosticSeverity.error],
    ['CLI/GoModulePathNotAllowed', DiagnosticSeverity.error],
    ['CLI/BinaryNameNotAllowed', DiagnosticSeverity.error],
    ['CLI/GoSdkVersionMismatch', DiagnosticSeverity.error],
    ['CLI/GoVersionTooLow', DiagnosticSeverity.error],
    ['CLI/HomebrewTapInvalid', DiagnosticSeverity.error],
    ['CLI/HomebrewNotSigned', DiagnosticSeverity.note],
    ['CLI/DerivedName', DiagnosticSeverity.note],
  ])('catalogues %s at %s, owner F30 (M10 task 793)', (code, severity) => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code,
      allowedSeverities: [severity],
      owner: 'F30',
    });
  });

  it('catalogues Migration/LeftoverStainlessFile at Error, owner F2 (M19 design §2.2, §4.5)', () => {
    expect(definitionsWithoutMeanings).toContainEqual({
      code: 'Migration/LeftoverStainlessFile',
      allowedSeverities: [DiagnosticSeverity.error],
      owner: 'F2',
    });
  });

  it('catalogues exactly the eleven Import/* codes', () => {
    const importCodes = diagnosticCatalogue.filter((definition) =>
      definition.code.startsWith('Import/'),
    );

    expect(importCodes).toHaveLength(11);
  });
});

describe('severityRank', () => {
  it('lists severities from most to least severe', () => {
    expect(severityRank).toEqual([
      DiagnosticSeverity.fatal,
      DiagnosticSeverity.error,
      DiagnosticSeverity.warning,
      DiagnosticSeverity.note,
    ]);
  });
});
