/** Config file names read identically (D5): `stainlex.yml` and the Stainless `stainless.yml`. */
export const configFileNames: readonly string[] = ['stainlex.yml', 'stainless.yml'];

/** The only config file discovery reads from the current directory (M19 design §2.2 rule 3). */
export const stainlexConfigFileName = 'stainlex.yml';

/** The suffix of the Stainless per-project config form. */
export const configFileSuffix = '.stainless.yml';

/** The suffix of a per-project stainlex config, which discovery never picks but `--config` can name. */
export const perProjectStainlexSuffix = '.stainlex.yml';
