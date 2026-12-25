import { DiagnosticSeverity } from '@stainlex/writer-kit';

import { CliShapeKind } from '../enums/cli-shape-kind.enum.js';
import type { ICliShapeDiagnostic } from '../interfaces/i-cli-shape-diagnostic.js';
import { cliShapeOwner } from './cli-target.constant.js';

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
  [CliShapeKind.goModulePathNotAllowed]: {
    code: 'CLI/GoModulePathNotAllowed',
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
  [CliShapeKind.homebrewNotSigned]: {
    code: 'CLI/HomebrewNotSigned',
    severity: DiagnosticSeverity.note,
  },
  [CliShapeKind.derivedName]: {
    code: 'CLI/DerivedName',
    severity: DiagnosticSeverity.note,
  },
};

/**
 * A finding's maintainer text (M18 H-9).
 *
 * @param reason - why it is one, with its evidence.
 * @param configPaths - the config keys it is about.
 * @returns the text.
 */
export const toShapeDetail = (reason: string, configPaths: readonly string[]): string =>
  `Owner: ${cliShapeOwner}. Reason: ${reason}. Config path: ${configPaths.join(', ')}.`;
