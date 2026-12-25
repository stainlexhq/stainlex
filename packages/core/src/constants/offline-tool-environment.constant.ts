import { goNoDownloadEnvironment } from '@stainlex/writer-kit';

/**
 * What every child of an offline run gets on top of everything else in its environment, so no tool stainlex starts
 * can fetch what it finds missing (M11 lane C, finding C-1).
 *
 * @remarks
 * - `go` downloads no module and no toolchain.
 * - Nothing is needed for the other checks: uv is given `--offline` or never started, and `tsc`, Jest, mypy,
 *   pytest and the pinned pyright resolve only what is installed.
 */
export const offlineToolEnvironment: Readonly<Record<string, string>> = {
  ...goNoDownloadEnvironment,
};
