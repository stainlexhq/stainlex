import { configSchemaUrl } from '@stainlex/config';

import type { IImportChecklistItem } from '../interfaces/i-import-checklist-item.js';

/**
 * The YAML language server's schema comment, `# yaml-language-server: $schema=<url>`, whose URL is
 * captured (M19 design §2.4).
 */
export const schemaModelinePattern = /^#\s*yaml-language-server:\s*\$schema=(\S+)\s*$/;

/**
 * The schema URLs a Stainless modeline names: `https://app.stainless.com/config.schema.json`, and
 * the older `app.stainlessapi.com/config-internal.schema.json` (compatibility mode §2, raw 01 §1).
 */
export const stainlessSchemaUrlPattern = /^https?:\/\/app\.stainless(?:api)?\.com\//;

/**
 * The modeline the Stainless import writes as line 1 of `stainlex.yml` (M19 design §2.4, D182):
 * unversioned, so no upgrade rewrites it, and naming no Stainless host.
 */
export const stainlexModeline = `# yaml-language-server: $schema=${configSchemaUrl}`;

/**
 * The upload action a Stainless workflow uses to send its spec to the hosted service (M19 design
 * appendix §5.2, C9). Each `uses:` line naming it becomes one checklist line.
 */
export const stainlessUploadActionCoordinate = 'stainless-api/upload-openapi-spec-action';

/** Where GitHub keeps workflow files, as a POSIX path from the repository root (C9). */
export const workflowDirectoryPrefix = '.github/workflows/';

/** What to do with a workflow line that uses the Stainless upload action (C9). */
export const uploadActionChecklistAction =
  'Replace the Stainless upload action with the stainlex action, which takes the same inputs. Keep the workflow file name: branch protection names its job.';

/** What to do with a tracked file that still names a renamed Stainless config (appendix §5.2). */
export const renamedConfigChecklistAction =
  'This line names a Stainless config the import renamed to its stainlex name: update it, or the tool that reads it will no longer find the file.';

/** What to do when several per-project configs were imported and nothing names one (C2). */
export const severalConfigsChecklistAction =
  'Several per-project configs were imported, so discovery cannot pick one: pass --config <name>.stainlex.yml, or add .stainlex/workspace.json with stainless_config naming it.';

/**
 * The steps outside the repository every Stainless import lists last, in this order (M19 design
 * appendix §5.2, C10–C12). They are never read or acted on by stainlex (P8).
 */
export const stainlessSettingsChecklist: readonly IImportChecklistItem[] = [
  {
    location: 'repository settings: secrets and variables',
    action:
      'Delete the Stainless API key secret and the Stainless project variable, and remove the OIDC trust the Stainless service used; stainlex reads none of them.',
  },
  {
    location: 'repository branches',
    action:
      'Delete the Stainless Studio branches once nothing you need is left on them; stainlex never reads them.',
  },
  {
    location: 'GitHub App installations',
    action:
      "Uninstall the Stainless GitHub App after adopt's freeze, so its bot no longer writes to the SDK repositories.",
  },
];
