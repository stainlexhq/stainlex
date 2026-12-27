import type { KeyOwnershipRegistryService, KeyPathService } from '@stainlex/config';

import type { AnnotatedNodeWalkService } from '../services/annotated-node-walk.service.js';
import type { AnnotationFragmentMergeService } from '../services/annotation-fragment-merge.service.js';
import type { AnnotationRuleKeyService } from '../services/annotation-rule-key.service.js';

/**
 * The collaborators of `SpecAnnotationConversionService` (M19 design §4.2).
 */
export interface ISpecAnnotationConversionParts {
  /** Lists the spec objects an annotation can sit on. */
  annotatedNodeWalkService: AnnotatedNodeWalkService;
  /** Joins the rules' fragments and reports conflicts. */
  annotationFragmentMergeService: AnnotationFragmentMergeService;
  /** Checks each rule's declared keys before the walk, and each fragment against them. */
  annotationRuleKeyService: AnnotationRuleKeyService;
  /** Checks each config target pattern is documented. */
  keyOwnershipRegistryService: KeyOwnershipRegistryService;
  /** Matches a fragment's key path against the target patterns. */
  keyPathService: KeyPathService;
  /** The key patterns a rule may write: `annotationConfigTargets`, or a narrower list. */
  configTargets: readonly string[];
}
