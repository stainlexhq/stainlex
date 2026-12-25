import type { DiagnosticCollector } from '@stainlex/diagnostics';

import { fernSourceOf } from '../constants/fern-annotation-rules.constant.js';
import type { IFernAnnotationSite } from '../interfaces/i-fern-annotation-site.js';
import type { IImportFindingRequest } from '../interfaces/i-import-finding-request.js';
import type { ImportFindingService } from './import-finding.service.js';

/**
 * Raises the `Import/*` findings about Fern annotations (M19 task 1518): each points at the spec
 * object that carries the extension and cites the Fern page its mapping follows.
 */
export class FernAnnotationFindingService {
  public constructor(private readonly findingService: ImportFindingService) {}

  /** Warning `Import/NoEquivalent`: the extension has no stainlex meaning. */
  public noEquivalent(
    message: string,
    site: IFernAnnotationSite,
    collector: DiagnosticCollector,
  ): void {
    this.findingService.noEquivalent(this.toRequest(message, site), collector);
  }

  /** Note `Import/NotImported`: the extension is docs-only or a badge, with no effect on the SDK. */
  public notImported(
    message: string,
    site: IFernAnnotationSite,
    collector: DiagnosticCollector,
  ): void {
    this.findingService.notImported(this.toRequest(message, site), collector);
  }

  /** Warning `Import/PartialMapping`: part of the extension's value is carried, the rest is not. */
  public partialMapping(
    message: string,
    site: IFernAnnotationSite,
    collector: DiagnosticCollector,
  ): void {
    this.findingService.partialMapping(this.toRequest(message, site), collector);
  }

  private toRequest(message: string, site: IFernAnnotationSite): IImportFindingRequest {
    return {
      message,
      file: null,
      line: null,
      specPointer: site.pointer,
      source: fernSourceOf(site.extension),
      fix: null,
    };
  }
}
