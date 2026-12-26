import type { ICliGoImport } from './i-cli-go-import.js';

/** One top-level declaration of a generated Go file, or a part of one, with what it imports. */
export interface ICliGoDeclaration {
  /** Its lines, as `gofmt` lays them out. */
  lines: readonly string[];
  /** The packages its lines use. */
  imports: readonly ICliGoImport[];
}
