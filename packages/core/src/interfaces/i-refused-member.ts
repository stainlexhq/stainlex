import type { IShapeMember } from './i-shape-member.js';

/**
 * The member a refused shape belongs to, with whether the target still writes something that uses it
 * (`ShapeMemberService.resolveRefusedMember`, task 1313).
 */
export interface IRefusedMember extends IShapeMember {
  /**
   * Whether a config `skip` on it alone leaves it out cleanly: a method, or a model no other model
   * and no method the target writes names. A pagination scheme has no Stainless `skip` (Q4 (b)), and
   * skipping a used model would leave its users naming a type that does not exist (review I1), so
   * their refusals offer only `--skip-unsupported`, which leaves out what uses them too, and carry
   * no patch.
   */
  isSkippableInConfig: boolean;
}
