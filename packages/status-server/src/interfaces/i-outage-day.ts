import type { IImportedComponentDay } from '@stainlex/status';

/** How long a component was down on one day. */
export type OutageDay = Omit<IImportedComponentDay, 'componentId'>;
