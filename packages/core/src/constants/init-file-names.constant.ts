/** The config `init` writes when the directory has none. */
export const initConfigFileName = 'stainlex.yml';

/**
 * The directory the workspace file's `targets.<name>.output_path` entries sit in, written
 * `sdks/<target>` as the missing-output-path message suggests (stainlex's own choice; Stainless
 * documents no default).
 */
export const initOutputDirectory = 'sdks';
