import type { AdoptionDatePairingService } from '../services/adoption-date-pairing.service.js';
import type { PreMigrationConfigService } from '../services/pre-migration-config.service.js';

/**
 * The services `AdoptionInputPinningService` delegates to.
 */
export interface IAdoptionInputPinningParts {
  /** Runs rung 4, the config-repo date pairing. */
  adoptionDatePairingService: AdoptionDatePairingService;
  /** Finds a migrated config's pre-migration bytes in git, for rung 2 (M19 design §4.6). */
  preMigrationConfigService: PreMigrationConfigService;
}
