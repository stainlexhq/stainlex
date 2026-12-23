import type { ISkippableTargetConfig } from '../interfaces/i-skippable-target-config.js';
import type { ITargetsConfig } from '../interfaces/i-targets-config.js';

/**
 * The forms `targets.<target>.production_repo` names a repository in: `owner/name`, with an optional
 * `#branch` (F37). The owner and the name each hold only GitHub's characters (`A-Z`, `a-z`, `0-9`,
 * `_`, `.`, `-`), neither is dots alone, and exactly one `/` separates them, so no `\`, `:`, space
 * or `..` segment ever names a repository (ruling R45). The one rule every reader shares: Go's module
 * path, the `build --integrate` clone check, adoption and the Python repository links (R44).
 */
export const productionRepoPattern =
  /^(?!\.+\/)(?<organisation>[\w.-]+)\/(?!\.+(?:#|$))(?<repository>[\w.-]+)(?:#.*)?$/;

/**
 * Resolves a target's repository, the one answer every reader of `production_repo` shares: the SDK
 * model, `build --integrate`, adoption and release mode (F37, task 1374, rulings R36 and R44).
 *
 * @remarks
 * A `production_repo` that names its organisation is kept as written: every pinned config that sets
 * `github_org` also sets each `production_repo` as `org/repo` with the same organisation (H
 * `openapi.stainless.yml:7,86,96@d0fe5da`, `test/fixtures/config/real/knocklabs-docs/stainless.yml:8,29,37`),
 * and the SDKs link that repository (H `pyproject.toml:38-39@9be4f05`, knock-go `go.mod:1@4b86a0d`). A
 * bare `repo[#branch]` is filed under `organization.github_org`: F37's reading of `github_org` as the
 * default organisation, UNCONFIRMED, since no pin shows a bare `production_repo`. `github_org` alone
 * derives no repository, UNCONFIRMED too: no pin shows a target without `production_repo`, and
 * Stainless's own unpublished repository is its staging one, whose organisation is not `github_org`
 * (knock-go `.github/workflows/ci.yml:15@4b86a0d`). An empty `github_org` is no organisation. A bare
 * repo no organisation files, or any value that is not `org/repo[#branch]` (`productionRepoPattern`),
 * names no repository, so no reader links, derives or clones one from it (R44).
 *
 * @param productionRepo - `targets.<target>.production_repo`, if set.
 * @param githubOrg - `organization.github_org`, if set.
 * @returns the repository as `org/repo[#branch]`, or `undefined` when it names none.
 */
export const resolveProductionRepo = (
  productionRepo: string | null | undefined,
  githubOrg: string | undefined,
): string | undefined => {
  if (productionRepo === null || productionRepo === undefined) {
    return undefined;
  }
  // An unset or empty organisation leaves `/repo`, which the pattern refuses.
  const filed = `${githubOrg ?? ''}/${productionRepo}`;
  return [productionRepo, filed].find((candidate) => productionRepoPattern.test(candidate));
};

/**
 * Reads the repository a resolved `production_repo` names, without its `#branch`: what the SDKs
 * link and the clone's `origin` must end in (F22, F37, R44).
 *
 * @param productionRepo - the resolved `production_repo` (`resolveProductionRepo`), if any.
 * @returns `org/repo`, or `null` when the value names no repository (`productionRepoPattern`).
 */
export const resolveRepositorySlug = (productionRepo: string | null | undefined): string | null => {
  const repository = productionRepoPattern.exec(productionRepo ?? '')?.groups;
  return repository === undefined ? null : `${repository.organisation}/${repository.repository}`;
};

/**
 * Finds the targets whose `production_repo` names a repository: the rule release mode and
 * `release status` share to pick the target an SDK repository belongs to (F38).
 *
 * @remarks
 * The match is on `owner/repo`, ignoring case and any `#branch`: a stainlex rule, UNCONFIRMED against
 * Stainless, whose hosted service knew the repository of each target.
 *
 * @param targets - the config's `targets` section, if there is one.
 * @param repository - `owner/repo`.
 * @param githubOrg - `organization.github_org`, which files a bare `production_repo` (`resolveProductionRepo`).
 * @returns the matching target names in ordinal order; empty when none names the repository.
 */
export const findTargetsNamingRepository = (
  targets: ITargetsConfig | undefined,
  repository: string,
  githubOrg: string | undefined,
): string[] => {
  const blocks: Readonly<Record<string, ISkippableTargetConfig | undefined>> = { ...targets };
  return Object.keys(blocks)
    .filter(
      (name) =>
        resolveRepositorySlug(
          resolveProductionRepo(blocks[name]?.production_repo, githubOrg),
        )?.toLowerCase() === repository.toLowerCase(),
    )
    .sort((left, right) => (left < right ? -1 : Number(left > right)));
};
