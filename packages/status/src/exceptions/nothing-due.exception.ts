import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised by the plan of an import when nothing is left to write, since somebody changed the page after the import had looked (F50,
 * design part 3 §13). `ImportMergeService` catches it: nobody ever sees it, and nothing is logged.
 */
export class NothingDueException extends DomainException {
  readonly code = 'Status/NothingDue';

  readonly exitCode = 1;

  constructor() {
    super('Nothing is left to import in this batch.');
  }
}
