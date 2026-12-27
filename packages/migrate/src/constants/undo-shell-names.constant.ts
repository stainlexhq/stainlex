import { UndoShellKind } from '../enums/undo-shell-kind.enum.js';

/** How a message names the shell its undo commands are written for. */
export const undoShellNames: Readonly<Record<UndoShellKind, string>> = {
  [UndoShellKind.posix]: 'a POSIX shell',
  [UndoShellKind.powershell]: 'PowerShell',
};
