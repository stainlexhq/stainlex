import type { IArtefactsModule } from '@stainlex/artefacts';
import type { IRegistryPublisher } from '@stainlex/release';
import type { ITargetWriter } from '@stainlex/writer-kit';

/**
 * A registered writer and the artefacts built from its language profile, which write the files
 * beside that writer's source (README, `api.md`, `.stats.yml`, ...), and its registry publishers.
 */
export interface IWriterArtefacts {
  /** The target's registered writer. */
  writer: ITargetWriter;
  /**
   * The artefacts services built from `writer.languageProfile`, or `null` for a writer with no
   * language profile (`isSdkTargetWriter`), which gets no README, `api.md` or other artefact.
   */
  artefactsModule: IArtefactsModule | null;
  /**
   * The registry publishers whose files this target's output carries, for example npm for
   * TypeScript (F39, task 579). Empty for a target that publishes by tag or not yet.
   */
  registryPublishers: readonly IRegistryPublisher[];
}
