import type { SpecPointerService } from '@stainlex/openapi';
import {
  ClientConstructionRenderService,
  type ILanguageProfile,
  MethodCallRenderService,
} from '@stainlex/writer-kit';

import { pythonReadmeTarget } from './constants/python-readme-target.constant.js';
import type { IArtefactsModule } from './interfaces/i-artefacts-module.js';
import type { IReadmeSectionSource } from './interfaces/i-readme-section-builders.js';
import { ApiMdFileService } from './services/api-md-file.service.js';
import { ApiMdMethodLineService } from './services/api-md-method-line.service.js';
import { BreakingChangeWorkflowService } from './services/breaking-change-workflow.service.js';
import { LicenseFileService } from './services/license-file.service.js';
import { MigrationFileService } from './services/migration-file.service.js';
import { MockSpecFileService } from './services/mock-spec-file.service.js';
import { OrganisationFilesService } from './services/organisation-files.service.js';
import { ProfileReadmeSectionService } from './services/profile-readme-section.service.js';
import { PythonReadmeAdvancedSectionService } from './services/python-readme-advanced-section.service.js';
import { PythonReadmeBehaviourSectionService } from './services/python-readme-behaviour-section.service.js';
import { PythonReadmeIntroSectionService } from './services/python-readme-intro-section.service.js';
import { PythonReadmeSnippetService } from './services/python-readme-snippet.service.js';
import { ReadmeAdvancedSectionService } from './services/readme-advanced-section.service.js';
import { ReadmeFileService } from './services/readme-file.service.js';
import { ReadmeSectionService } from './services/readme-section.service.js';
import { ReadmeSnippetService } from './services/readme-snippet.service.js';
import { ReadmeStreamingUploadSectionService } from './services/readme-streaming-upload-section.service.js';
import { StatsFileService } from './services/stats-file.service.js';

/**
 * Builds the services that write the README's sections: the profile's own for a target whose
 * profile writes its section text, Python's, which write O's text, for the Python target, and
 * TypeScript's for any other.
 *
 * @param languageProfile - the writer's language profile.
 * @param readmeSnippetService - builds the code the sections hold.
 * @param methodCallRenderService - renders a config value as a literal, and a slot's call.
 * @param clientConstructionRenderService - writes the client's construction.
 * @returns the section sources, whose builders the profile's `readmeSectionPlan` picks from.
 */
function listReadmeSectionSources(
  languageProfile: ILanguageProfile,
  readmeSnippetService: ReadmeSnippetService,
  methodCallRenderService: MethodCallRenderService,
  clientConstructionRenderService: ClientConstructionRenderService,
): IReadmeSectionSource[] {
  const readmeSectionService = new ReadmeSectionService(
    readmeSnippetService,
    methodCallRenderService,
    clientConstructionRenderService,
    languageProfile,
  );
  if (languageProfile.renderReadmeSection !== undefined) {
    return [new ProfileReadmeSectionService(languageProfile, readmeSectionService)];
  }
  if (languageProfile.target === pythonReadmeTarget) {
    const pythonReadmeSnippetService = new PythonReadmeSnippetService(
      readmeSnippetService,
      languageProfile,
    );
    return [
      new PythonReadmeIntroSectionService(
        pythonReadmeSnippetService,
        readmeSectionService,
        languageProfile,
      ),
      new PythonReadmeBehaviourSectionService(
        pythonReadmeSnippetService,
        methodCallRenderService,
        languageProfile,
      ),
      new PythonReadmeAdvancedSectionService(pythonReadmeSnippetService),
    ];
  }
  return [
    readmeSectionService,
    new ReadmeStreamingUploadSectionService(
      readmeSnippetService,
      methodCallRenderService,
      clientConstructionRenderService,
      languageProfile,
    ),
    new ReadmeAdvancedSectionService(
      readmeSnippetService,
      clientConstructionRenderService,
      languageProfile,
    ),
  ];
}

/**
 * Wires the artefacts package: constructs its services and hands them to the composition root.
 *
 * @param languageProfile - the writer's language profile, so the README and `api.md` name, quote,
 *   stream and lay out exactly as the writer does, and name the writer's own package.
 * @param specPointerService - reads the pointers the mock spec file follows.
 * @returns the services that write the files beside an SDK's source. All are stateless, so one
 *   instance serves the whole run.
 * @remarks
 * The artefacts read only the SDK model and the validated config they are given at `build` time.
 * The language profile and the pointer service are the composition root's single instances.
 */
export function createArtefactsModule(
  languageProfile: ILanguageProfile,
  specPointerService: SpecPointerService,
): IArtefactsModule {
  const methodCallRenderService = new MethodCallRenderService(languageProfile);
  const clientConstructionRenderService = new ClientConstructionRenderService(languageProfile);
  const readmeSnippetService = new ReadmeSnippetService(
    languageProfile,
    clientConstructionRenderService,
  );
  // api.md: reads the writer's own layout, so its links and names match the files written.
  const apiMdFileService = new ApiMdFileService(
    languageProfile,
    new ApiMdMethodLineService(languageProfile),
  );
  return {
    apiMdFileService,
    breakingChangeWorkflowService: new BreakingChangeWorkflowService(languageProfile),
    licenseFileService: new LicenseFileService(),
    migrationFileService: new MigrationFileService(languageProfile),
    mockSpecFileService: new MockSpecFileService(specPointerService),
    organisationFilesService: new OrganisationFilesService(languageProfile),
    methodCallRenderService,
    readmeFileService: new ReadmeFileService(
      methodCallRenderService,
      listReadmeSectionSources(
        languageProfile,
        readmeSnippetService,
        methodCallRenderService,
        clientConstructionRenderService,
      ),
      languageProfile,
    ),
    statsFileService: new StatsFileService(),
  };
}
