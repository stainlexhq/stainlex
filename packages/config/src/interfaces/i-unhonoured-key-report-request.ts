import type { IUnhonouredKeyReportScope } from './i-unhonoured-key-report-scope.js';

/**
 * What one unhonoured-key report is asked for: the config, the targets it enables, the targets with
 * a writer, the `build --target` selection and the collector. The report resolves the rest of its
 * scope from these.
 */
export type IUnhonouredKeyReportRequest = Pick<
  IUnhonouredKeyReportScope,
  'document' | 'enabledTargets' | 'shippedTargets' | 'selectedTargets' | 'collector'
>;
