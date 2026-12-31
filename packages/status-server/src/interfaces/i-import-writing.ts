import type {
  ComponentDayImportService,
  ComponentImportService,
  EventImportService,
  IStatusReader,
  PageImportService,
  TemplateImportService,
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
  /** Is called before each batch, which it can prevent by rejecting: when the import has lost its lease. */
  beforeBatch?: () => Promise<void>;
}

/** Something that could not be brought over after all. */
export interface IImportProblem {
  /** What it is called, such as `Logo`. */
  name: string;
  /** Why, and what to do about it. */
  text: string;
}

/** Problems of which the same is said. */
export interface IGroupedProblem extends IImportProblem {
  /** The first of them by name; empty when it is one alone. */
  names: string;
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

/** What the service works with that brings the uptime over. */
export interface IImportUptimeParts extends Pick<IImportComponentParts, 'staging' | 'random'> {
  dayImports: ComponentDayImportService;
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
  templateImports: TemplateImportService;
}

/** What the service works with that brings the settings of the page over. */
export interface IImportPageParts {
  reader: IStatusReader;
  staging: ImportStagingService;
  /** Makes the page, and writes what an import brings of its settings. */
  pageImports: PageImportService;
  images: ImportImageService;
  secretSource: ISecretSource;
  /** As in {@link IImportComponentParts}. */
  random: IRandom;
}
