import type { IFernSpecSource } from './i-fern-spec-source.js';

/**
 * Which overlays `FernConfigImporter` translates, and what their reasons are relative to.
 */
export interface IFernOverlayRequest {
  /** The spec entry of the config file, which names the overlays; `undefined` when `--spec` replaced it. */
  specSource: IFernSpecSource | undefined;
  /** The project root; transform reasons name files relative to it. */
  rootDirectory: string;
}
