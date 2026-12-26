/**
 * Which guessed names the shipped targets accept: the writers' `ILanguageProfile` checks, combined by
 * the composition root, so this package stays target-agnostic.
 */
export interface ISdkNameRules {
  /**
   * Whether every target can name its client after an organization (`ILanguageProfile.isClientNameWritable`).
   *
   * @param organizationName - the name as `organization.name` would hold it.
   * @returns `true` when each can.
   */
  isClientNameWritable(organizationName: string): boolean;
  /**
   * Whether a target takes a package name (`ILanguageProfile.isPackageNameWritable`).
   *
   * @param target - the target.
   * @param packageName - the name as its `package_name` would hold it.
   * @returns `true` when it does.
   */
  isPackageNameWritable(target: string, packageName: string): boolean;
}
