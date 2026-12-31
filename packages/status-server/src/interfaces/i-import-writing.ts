import type {
  ComponentImportService,
  EventImportService,
  IStatusReader,
  PageSettingsService,
  TemplateService,
} from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import type { ISecretSource } from '../ports/secret-source.port.js';
import type { HtmlToMarkdownService } from '../services/html-to-markdown.service.js';
import type { ImportImageService } from '../services/import-image.service.js';
import type { ImportStagingService } from '../services/import-staging.service.js';

/** From where to where rows are brought over. */
export interface IImportTarget {
  /** The import whose rows are read. */
  importId: string;
  /** The page here. */
  pageId: string;
}

/** Something that could not be brought over after all. */
export interface IImportProblem {
  /** What it is called, such as `Logo`. */
  name: string;
  /** Why, and what to do about it. */
  text: string;
}

/** What came of the settings of a page. */
export interface IImportedPage {
  /** The page here. A new one has the id it had in Statuspage. */
  pageId: string;
  /** What must be set by hand; empty when everything came over. */
  problems: readonly IImportProblem[];
}

/** What the services work with that bring components and their uptime over. */
export interface IImportComponentParts {
  staging: ImportStagingService;
  componentImports: ComponentImportService;
  /** For the ids of the changes. */
  random: IRandom;
}

/** What the services work with that bring incidents and maintenances over. */
export interface IImportEventParts {
  staging: ImportStagingService;
  eventImports: EventImportService;
  /** Turns their texts into Markdown. */
  texts: HtmlToMarkdownService;
  /** As in {@link IImportComponentParts}. */
  random: IRandom;
}

/** What the service works with that brings the templates over. */
export interface IImportTemplateParts extends Pick<
  IImportEventParts,
  'staging' | 'texts' | 'random'
> {
  templates: TemplateService;
}

/** What the service works with that brings the settings of the page over. */
export interface IImportPageParts {
  reader: IStatusReader;
  staging: ImportStagingService;
  pageSettings: PageSettingsService;
  images: ImportImageService;
  secretSource: ISecretSource;
  /** As in {@link IImportComponentParts}. */
  random: IRandom;
}
