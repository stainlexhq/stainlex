import type { ISdkTargetWriter } from '../ports/sdk-target-writer.port.js';
import type { ITargetWriter } from '../ports/target-writer.port.js';

/**
 * Tells a language SDK's writer from a target with no language profile (M8 task 734, M20 S0).
 *
 * @param writer - a registered target writer.
 * @returns `true` when the writer carries a language profile, so core may read its README,
 *   `api.md`, reserved-name and README-check members; `false` for a target such as M20's docs site.
 * @remarks
 * The language profile is the member every SDK writer has and no other writer does, so its presence
 * is the discriminant.
 */
export const isSdkTargetWriter = (writer: ITargetWriter): writer is ISdkTargetWriter =>
  'languageProfile' in writer;
