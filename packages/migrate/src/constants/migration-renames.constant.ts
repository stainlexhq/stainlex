import { stainlexSiteUrl } from '@stainlex/artefacts';
import { deprecatedKeys } from '@stainlex/config';

import type { IMigrationRename } from '../interfaces/i-migration-rename.js';

/** The public docs page of the key map, which records the rename that has no schema capture behind it. */
const keyMappingTargets = `${stainlexSiteUrl}/docs/key-mapping-targets`;

/**
 * The renames the key map records, besides `targets.node` (read through `nodeTargetSynonyms`).
 *
 * @remarks
 * The two schema-flagged renames come from `deprecatedKeys`, which `ConfigValidationService` also
 * reads, so the two cannot disagree. `targets.python.publish.pypi.package_name` is the key map's
 * one other rename; it is not in `deprecatedKeys`, because stainlex raises no `Config/Deprecated`
 * for it. A key beneath a renamed key is renamed with it.
 */
export const migrationRenames: readonly IMigrationRename[] = [
  ...deprecatedKeys.map((deprecatedKey) => ({
    ...deprecatedKey,
    diagnosticCode: 'Config/Deprecated',
  })),
  {
    keyPath: 'targets.python.publish.pypi.package_name',
    replacement: 'targets.python.project_name',
    source: keyMappingTargets,
    diagnosticCode: 'Python/PyPiPackageNameDeprecated',
  },
];
