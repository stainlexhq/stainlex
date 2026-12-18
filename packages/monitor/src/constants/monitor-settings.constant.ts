/** The settings file's name, in the monitors directory beside the check files (F48, M17 design §3.3, G-2). */
export const settingsFileName = 'config.yml';

/**
 * The one form a secret-bearing settings value takes: exactly one `{{env.NAME}}` (M17 appendix §B); group 1 is the
 * variable name.
 */
export const settingsSecretReferencePattern = /^\{\{env\.([A-Za-z_][A-Za-z0-9_]*)\}\}$/;
