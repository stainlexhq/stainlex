import type { IConfigLocation } from '../interfaces/i-config-location.js';
import type { IDiagnostic } from '../interfaces/i-diagnostic.js';
import type { IFixPatch } from '../interfaces/i-fix-patch.js';
import type { ISpecLocation } from '../interfaces/i-spec-location.js';
import type { ISurfaceLocation } from '../interfaces/i-surface-location.js';

/**
 * Renders diagnostics as the JSON that `--format json`, Studio and the language server consume.
 */
export class DiagnosticJsonService {
  /**
   * Serialises diagnostics to JSON text.
   *
   * @param diagnostics - the diagnostics to write, in the order they should appear.
   * @returns a two-space-indented JSON array ending in a single line feed. Keys are written in a
   *   fixed order, so the same diagnostics always produce the same bytes. `patch` and `detail` are
   *   the keys left out when the diagnostic has none (result schema v2 and v7, F42).
   * @remarks
   * Every key is copied out explicitly instead of serialising the object as given, so the output
   * order never depends on how a stage happened to build the diagnostic (P3), and a field added to
   * `IDiagnostic` later cannot reach users without being placed here on purpose.
   */
  toJson(diagnostics: readonly IDiagnostic[]): string {
    return `${JSON.stringify(this.toOrderedDiagnostics(diagnostics), null, 2)}\n`;
  }

  /**
   * Copies diagnostics with their keys in the fixed JSON order, for a caller that embeds them in a
   * larger JSON document, such as the CLI's `--format json` result.
   *
   * @param diagnostics - the diagnostics, in the order they should appear.
   * @returns new objects whose keys serialise in the same order as {@link toJson}'s.
   */
  toOrderedDiagnostics(diagnostics: readonly IDiagnostic[]): IDiagnostic[] {
    return diagnostics.map((diagnostic) => this.toOrderedDiagnostic(diagnostic));
  }

  private toOrderedDiagnostic(diagnostic: IDiagnostic): IDiagnostic {
    return {
      code: diagnostic.code,
      severity: diagnostic.severity,
      message: diagnostic.message,
      location: {
        spec: diagnostic.location.spec && this.toOrderedSpecLocation(diagnostic.location.spec),
        config:
          diagnostic.location.config && this.toOrderedConfigLocation(diagnostic.location.config),
        surface:
          diagnostic.location.surface && this.toOrderedSurfaceLocation(diagnostic.location.surface),
      },
      target: diagnostic.target,
      fix: diagnostic.fix,
      ...(diagnostic.patch && { patch: this.toOrderedPatch(diagnostic.patch) }),
      ...(diagnostic.detail === undefined ? {} : { detail: diagnostic.detail }),
    };
  }

  /**
   * Copies a fix patch with its operation keys in the fixed JSON order.
   *
   * @param patch - the diagnostic's patch.
   * @returns a new patch whose operations serialise as `kind`, `keyPath`, `value`, in their given
   *   order, which is the order they are applied in.
   */
  private toOrderedPatch(patch: IFixPatch): IFixPatch {
    return {
      operations: patch.operations.map((operation) => ({
        kind: operation.kind,
        keyPath: operation.keyPath,
        value: operation.value,
      })),
    };
  }

  private toOrderedSpecLocation(location: ISpecLocation): ISpecLocation {
    return {
      file: location.file,
      line: location.line,
      column: location.column,
      jsonPointer: location.jsonPointer,
    };
  }

  private toOrderedConfigLocation(location: IConfigLocation): IConfigLocation {
    return {
      file: location.file,
      line: location.line,
      column: location.column,
      keyPath: location.keyPath,
    };
  }

  private toOrderedSurfaceLocation(location: ISurfaceLocation): ISurfaceLocation {
    return { target: location.target, symbol: location.symbol };
  }
}
