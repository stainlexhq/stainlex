import { DomainException } from '@stainlex/diagnostics';

import type { IExternalToolchain } from '../interfaces/i-external-toolchain.js';

/**
 * Raised when a check or conformance step needs an external toolchain (Python, uv or Go) that is
 * neither named by its environment variable nor on `PATH`.
 *
 * @remarks
 * Exit `1`, like `CheckCommandUnavailableException`: a program missing from the machine is a failed
 * step the user can act on, not a stainlex fault, and never a raw `ENOENT`. It is reported as the
 * diagnostic `Toolchain/NotFound` (`diagnosticCode`), so a caller that collects diagnostics raises
 * that code with this message.
 */
export class ToolchainNotFoundException extends DomainException {
  readonly code = 'toolchainNotFound';

  readonly exitCode = 1;

  /** The catalogue code this failure is reported as. */
  readonly diagnosticCode = 'Toolchain/NotFound';

  /**
   * @param toolchain - the toolchain that could not be found.
   */
  constructor(readonly toolchain: IExternalToolchain) {
    const pathHint = (toolchain.executableNames ?? []).length === 0 ? '' : ' or put it on PATH';
    super(
      `${toolchain.tool} was not found. Set ${toolchain.environmentVariable} to its executable${pathHint}. ${toolchain.installHint}`,
    );
  }
}
