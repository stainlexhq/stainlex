/**
 * The `organization` section of `stainless.yml`: the M0 subset stainlex validates.
 *
 * @remarks
 * Keys keep the file's own snake_case spelling, because they mirror an external vocabulary
 * (naming conventions, "Config interfaces mirror Stainless keys").
 */
export interface IOrganizationConfig {
  /** The organisation's name. The one key every config must have (D21). */
  readonly name: string;
  /** The URL of the API's documentation. */
  readonly docs?: string;
  /** The contact address shown in generated READMEs. */
  readonly contact?: string;
  /** Where vulnerabilities are reported, written into `SECURITY.md`; `contact` when unset (F34). */
  readonly security_contact?: string;
  /** A link to the security policy, written into `SECURITY.md` (F34). */
  readonly security_policy_url?: string;
  /** Extra policy terms, written into `SECURITY.md` as their own section (F34). */
  readonly security_policy_terms?: string;
  /** The GitHub organisation a bare `targets.<target>.production_repo` is filed under (F37). */
  readonly github_org?: string;
}
