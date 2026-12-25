/**
 * Whether a resource's methods become MCP tools, and the tags they carry, from `resources.<r>.mcp`
 * and every ancestor resource's (F31, D171, M8 task 708).
 *
 * @remarks
 * Resolved down the tree, so a writer never walks up it. The keys stay `Config/NotYetHonoured` until
 * M9 lands its reader; the model only carries them.
 */
export interface IMcpResourceExposureModel {
  /** `false` only when `mcp: false` is set on this resource or on an ancestor resource. */
  isExposed: boolean;
  /** The ancestors' `mcp.tags` first, outermost first, then its own, each in config order. */
  tags: readonly string[];
}
