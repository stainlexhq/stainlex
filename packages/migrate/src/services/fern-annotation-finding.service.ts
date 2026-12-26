import type { DiagnosticCollector } from '@stainlex/diagnostics';

import { fernSourceOf } from '../constants/fern-annotation-rules.constant.js';
import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import type { IFernAnnotationSite } from '../interfaces/i-fern-annotation-site.js';
import { reportNoEquivalent, reportNotImported, reportPartialMapping } from './import-finding.js';

/**
 * Raises the `Import/*` findings about Fern annotations (M19 task 1518): each names the spec object
 * that carries the extension and cites the Fern page its mapping follows.
 */
export class FernAnnotationFindingService {
  /** Warning `Import/NoEquivalent`: the extension has no stainlex meaning. */
  public noEquivalent(
    message: string,
    site: IFernAnnotationSite,
    collector: DiagnosticCollector,
  ): void {
    reportNoEquivalent(collector, {
      message: this.locate(message, site),
      fix: importStandardFixes.noEquivalent,
      reason: fernSourceOf(site.extension),
    });
  }

  /** Note `Import/NotImported`: the extension is docs-only or a badge, with no effect on the SDK. */
  public notImported(
    message: string,
    site: IFernAnnotationSite,
    collector: DiagnosticCollector,
  ): void {
    reportNotImported(
      collector,
      this.locate(message, site),
      importStandardFixes.notImported,
      fernSourceOf(site.extension),
    );
  }

  /** Warning `Import/PartialMapping`: part of the extension's value is carried, the rest is not. */
  public partialMapping(
    message: string,
    site: IFernAnnotationSite,
    collector: DiagnosticCollector,
  ): void {
    reportPartialMapping(
      collector,
      this.locate(message, site),
      importStandardFixes.partialMapping,
      fernSourceOf(site.extension),
    );
  }

  /** The message with the spec object that carries the extension. */
  private locate(message: string, site: IFernAnnotationSite): string {
    return `${message} (spec ${site.pointer === '' ? '/' : site.pointer})`;
  }
}
