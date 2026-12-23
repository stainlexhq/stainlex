import type { IPythonAnnotation } from './i-python-annotation.js';

/**
 * A body sent whole as one keyword argument (task 1324), which the call transforms as itself
 * rather than as a dict of keyword arguments.
 */
export interface IPythonWholeBody {
  /** The argument's Python name: `body`, unless `body_param_name` names it otherwise. */
  name: string;
  /**
   * What `maybe_transform` is given beside it: the argument's own annotation for an array
   * (`maybe_transform(body, SequenceNotStr[str])`, `H resources/workspaces/sessions/peers.py:238@9be4f05`),
   * or `null` for the params type, as H transforms a map
   * (`maybe_transform(body, peer_add_params.PeerAddParams)`, `:149`).
   */
  transformAnnotation: IPythonAnnotation | null;
}
