import type { IStatusReader } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { AdminPageService } from '../services/admin-page.service.js';
import type { AdminShellService } from '../services/admin-shell.service.js';
import type { ImportPreviewContentService } from '../services/import-preview-content.service.js';
import type { ImportProgressContentService } from '../services/import-progress-content.service.js';
import type { ImportResultContentService } from '../services/import-result-content.service.js';
import type { ImportRunService } from '../services/import-run.service.js';
import type { ImportStartContentService } from '../services/import-start-content.service.js';
import type { SafeHtml } from '../services/safe-html.function.js';
import type { IStatuspageImport } from './i-statuspage-import.js';

/** What the screen of the import works with (F50, design appendix §D, screen 11). */
export interface IImportScreenParts {
  /** Says how far the import is, and what it will do. */
  importer: Pick<IStatuspageImport, 'choices' | 'previews' | 'standings'>;
  /** Runs it behind the answers. */
  runs: ImportRunService;
  reader: IStatusReader;
  /** The only source of now. */
  clock: IClock;
  /** Answers once there is a page. */
  pages: AdminPageService;
  /** Frames the screen while there is none. */
  shell: AdminShellService;
  starts: ImportStartContentService;
  progresses: ImportProgressContentService;
  previews: ImportPreviewContentService;
  results: ImportResultContentService;
}

/** What the screen shows. */
export interface IImportScreenBody {
  title: string;
  /** The heading as it is drawn, when it has more than words. */
  heading?: SafeHtml;
  /** What stands under the heading. */
  note?: SafeHtml | string;
  /** What happened, or why something did not. */
  message?: SafeHtml | string;
  content: SafeHtml;
}
