import {
  type IRefusalRegistryEntry,
  type IUnwritableShapeRow,
  listRegistryEntries,
  ShapeEvidence,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

/**
 * The OpenAPI target's refusal rows (M20 design appendix E): what the published spec does not hold as
 * the user wrote it.
 */
export const openApiRefusalRows = {
  severalInputFiles: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase:
      'a spec made of several files is published as one bundled `openapi.yml`, not as copies of its files',
    reason: 'the repository serves one spec by its address, and a docs host reads one file',
    owner: 'F32 (M20)',
    evidence: ShapeEvidence.unseen,
  },
  aliases: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase:
      'a file with transforms or code samples has the values of YAML aliases written out in place; the unchanged copy keeps its anchors and aliases',
    reason: 'a change to one place an anchor is used would show in every other',
    owner: 'F32 (M20)',
    evidence: ShapeEvidence.unseen,
  },
  hyphenatedCodeSamples: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase:
      'a hand-written `x-code-samples` is published as `x-codeSamples`, with its samples as they are',
    reason: 'the same docs tools read both spellings, and Stainless documents both',
    owner: 'F36 (M20)',
    evidence: ShapeEvidence.unseen,
  },
  everyProviderOff: {
    kind: UnwritableShapeKind.notYetWritten,
    userPhrase:
      '`openapi.code_samples` with every docs tool set to false writes no code sample file, with a Note',
    reason: 'no docs tool names a field to write',
    owner: 'F36 (M20)',
    evidence: ShapeEvidence.unseen,
  },
} as const satisfies Readonly<Record<string, IUnwritableShapeRow>>;

/**
 * The OpenAPI refusal registry (M20 task 1556): every row with its stable id (`<table>.<key>`), in
 * declaration order. The support matrix renders it.
 */
export const openApiRefusalRegistry: readonly IRefusalRegistryEntry[] = listRegistryEntries(
  'spec',
  openApiRefusalRows,
);
