import { DiagnosticSeverity } from '@stainlex/writer-kit';

import { CliShapeKind } from '../enums/cli-shape-kind.enum.js';
import type { ICliShapeDiagnostic } from '../interfaces/i-cli-shape-diagnostic.js';

/**
 * The diagnostic each kind of CLI shape is raised as (M10 design §3.9, §4.2, D209): the three
 * `CLI/Unsupported*` codes are Stainless's, the rest are stainlex-only.
 */
export const cliShapeDiagnostics: Readonly<Record<CliShapeKind, ICliShapeDiagnostic>> = {
  [CliShapeKind.unsupportedMethodType]: {
    code: 'CLI/UnsupportedMethodType',
    severity: DiagnosticSeverity.warning,
  },
  [CliShapeKind.unsupportedCookie]: {
    code: 'CLI/UnsupportedCookie',
    severity: DiagnosticSeverity.warning,
  },
  [CliShapeKind.unsupportedContentType]: {
    code: 'CLI/UnsupportedContentType',
    severity: DiagnosticSeverity.warning,
  },
  [CliShapeKind.commandNameCollision]: {
    code: 'CLI/CommandNameCollision',
    severity: DiagnosticSeverity.error,
  },
  [CliShapeKind.goModuleUnresolved]: {
    code: 'CLI/GoModuleUnresolved',
    severity: DiagnosticSeverity.error,
  },
  [CliShapeKind.binaryNameNotAllowed]: {
    code: 'CLI/BinaryNameNotAllowed',
    severity: DiagnosticSeverity.error,
  },
  [CliShapeKind.goSdkVersionMismatch]: {
    code: 'CLI/GoSdkVersionMismatch',
    severity: DiagnosticSeverity.error,
  },
  [CliShapeKind.goVersionTooLow]: {
    code: 'CLI/GoVersionTooLow',
    severity: DiagnosticSeverity.error,
  },
  [CliShapeKind.homebrewTapInvalid]: {
    code: 'CLI/HomebrewTapInvalid',
    severity: DiagnosticSeverity.error,
  },
  [CliShapeKind.derivedName]: {
    code: 'CLI/DerivedName',
    severity: DiagnosticSeverity.note,
  },
};
