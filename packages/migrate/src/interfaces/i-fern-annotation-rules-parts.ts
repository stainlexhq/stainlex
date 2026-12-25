import type { FernAnnotationFindingService } from '../services/fern-annotation-finding.service.js';
import type { FernClientRuleService } from '../services/fern-client-rule.service.js';
import type { FernOperationRuleService } from '../services/fern-operation-rule.service.js';
import type { FernPaginationRuleService } from '../services/fern-pagination-rule.service.js';

/**
 * The collaborators of `FernAnnotationRulesService` (M19 task 1518).
 */
export interface IFernAnnotationRulesParts {
  /** Raises the findings of the rows that only report. */
  findingService: FernAnnotationFindingService;
  /** Converts `x-fern-pagination`. */
  paginationRuleService: FernPaginationRuleService;
  /** Converts the operation settings. */
  operationRuleService: FernOperationRuleService;
  /** Converts the client settings. */
  clientRuleService: FernClientRuleService;
}
