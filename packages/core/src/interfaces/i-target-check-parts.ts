import type { IMockServer } from '@stainlex/mock-server';

import type { CheckCommandRunnerService } from '../services/check-command-runner.service.js';
import type { CheckWorkspaceService } from '../services/check-workspace.service.js';
import type { ProjectCheckService } from '../services/project-check.service.js';
import type { PythonCheckEnvironmentService } from '../services/python-check-environment.service.js';
import type { ReadmeBlockCheckService } from '../services/readme-block-check.service.js';
import type { SnippetCheckService } from '../services/snippet-check.service.js';

/**
 * The collaborators of a target's checks, grouped so the constructor stays within the parameter cap.
 */
export interface ITargetCheckParts {
  /** Runs a target's lint and test commands, and finds their toolchain. */
  checkCommandRunnerService: CheckCommandRunnerService;
  /** Type-checks each README block against the SDK. */
  readmeBlockCheckService: ReadmeBlockCheckService;
  /** Type-checks each generated snippet against the SDK (F36, M8 task 717). */
  snippetCheckService: SnippetCheckService;
  /** Serves the SDK's bundled spec while its tests run. */
  mockServer: IMockServer;
  /** Prepares and locks a Python target's check environment (M18 task 1350). */
  pythonCheckEnvironmentService: PythonCheckEnvironmentService;
  /** Runs the check of a target that is part of the user's own project (M20 task 1553). */
  projectCheckService: ProjectCheckService;
  /** Checks the package a target writes beside its SDK (M9 task 765). */
  checkWorkspaceService: CheckWorkspaceService;
}
