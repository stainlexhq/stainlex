/** The npm packages to install into one folder of the user cache. */
export interface INpmInstallRequest {
  /** The folder, which holds `node_modules` afterwards. */
  directory: string;
  /** The packages, each as `name@version` or `name@range`. */
  packages: readonly string[];
}
