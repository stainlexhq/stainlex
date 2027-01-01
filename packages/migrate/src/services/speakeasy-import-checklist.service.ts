import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { speakeasyDirectoryName } from '../constants/speakeasy-files.constant.js';
import type { IImportChecklistItem } from '../interfaces/i-import-checklist-item.js';

/** The workflows Speakeasy writes: generation and publish, by file-name prefix. */
const speakeasyWorkflowPattern = /^sdk_(?:generation|publish).*\.ya?ml$/;
/** The directory the workflows are in. */
const workflowsDirectory = '.github/workflows';
/** The line that runs Speakeasy in a workflow. */
const speakeasyActionPattern = /uses:\s*speakeasy-api\//;

/**
 * Lists the steps of a Speakeasy import that lie outside `stainlex.yml` (M19 design appendix §5, as
 * the Stainless import's checklist): workflows to replace, a secret to delete, files to remove later.
 *
 * @remarks
 * Nothing is moved or deleted: a Speakeasy import keeps its source files (design §4.4), so the
 * parallel run keeps working. The list is in a stable order (P3).
 */
export class SpeakeasyImportChecklistService {
  /**
   * Builds the checklist.
   *
   * @param projectDirectory - the directory holding `.speakeasy/`, absolute.
   * @returns the steps: one per Speakeasy workflow, the API key secret, and the files to remove later.
   */
  public build(projectDirectory: string): readonly IImportChecklistItem[] {
    return [
      ...this.listWorkflowSteps(projectDirectory),
      {
        location: 'repository settings: secrets',
        action: 'Delete the SPEAKEASY_API_KEY secret once stainlex builds the SDK.',
      },
      {
        location: `${speakeasyDirectoryName}/`,
        action:
          'Kept as it is. Delete it, .genignore and RELEASES.md once you stop running Speakeasy.',
      },
    ];
  }

  /** One step per `sdk_generation*` or `sdk_publish*` workflow, at the line that runs Speakeasy. */
  private listWorkflowSteps(projectDirectory: string): readonly IImportChecklistItem[] {
    const directory = join(projectDirectory, workflowsDirectory);
    if (!existsSync(directory)) {
      return [];
    }
    return readdirSync(directory)
      .filter((name) => speakeasyWorkflowPattern.test(name))
      .toSorted()
      .map((name) => {
        const lines = readFileSync(join(directory, name), 'utf8').split(/\r\n|\r|\n/);
        const index = lines.findIndex((line) => speakeasyActionPattern.test(line));
        return {
          location: `${workflowsDirectory}/${name}${index === -1 ? '' : `:${String(index + 1)}`}`,
          action:
            'Replace the Speakeasy action with the stainlex action, `stainlexhq/stainlex/push@action-v0`; keep the file and job names, so branch protection and trusted publishers still match.',
        };
      });
  }
}
