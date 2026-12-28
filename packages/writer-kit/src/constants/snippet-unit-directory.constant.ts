/**
 * The directory, inside a target's check-only config directory, that holds one compile unit per
 * generated snippet (`snippets/<method>.<name>.<ext>`, or `snippets/<method>.<name>/main.go` for
 * Go). Never inside the SDK, which ships without them (F36, M8 task 717).
 *
 * @remarks
 * Shared by the writers whose check-only configs compile the units and by core, which reads the
 * compiler's findings back and names each failing unit's method.
 */
export const snippetUnitDirectory = 'snippets';
