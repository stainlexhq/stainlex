/** What every command of a project check is asked for: plain text, as it goes into a diagnostic. */
export const projectCheckEnvironment: Readonly<Record<string, string>> = {
  NO_COLOR: '1',
  FORCE_COLOR: '0',
};
