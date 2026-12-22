import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IRunscopeEnvironmentSource } from '../interfaces/i-runscope-environment-source.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';

/**
 * Reports an environment's `regions` and `remote_agents`: a check runs from one location, where it is run, so neither
 * is converted (mapping page section 5).
 *
 * @param itemBuilder - builds the items.
 * @param regionsOwner - the environment that supplies `regions`.
 * @param agentsOwner - the environment that supplies `remote_agents`.
 * @returns one `manual` item for each of the two that is set.
 */
export function reportLocations(
  itemBuilder: ImportItemBuilderService,
  regionsOwner: IRunscopeEnvironmentSource,
  agentsOwner: IRunscopeEnvironmentSource,
): IImportItem[] {
  const items: IImportItem[] = [];
  const regions = regionsOwner.environment.regions ?? [];
  if (regions.length > 0) {
    const reason = `The regions ${regions.join(', ')} are not converted: a check runs from one location, where it is run. Multi-region is a later phase.`;
    const action = 'Run the check where you want it to run from, in CI or the daemon.';
    items.push(itemBuilder.manual(itemBuilder.child(regionsOwner.site, 'regions'), reason, action));
  }
  const agents = agentsOwner.environment.remote_agents ?? [];
  if (agents.length > 0) {
    const reason = `${agents.length} remote agent(s) are not converted (shape:environment.remote_agents is UNCONFIRMED).`;
    const action = 'Run the stainlex daemon in the same network as the agent.';
    items.push(
      itemBuilder.manual(itemBuilder.child(agentsOwner.site, 'remote_agents'), reason, action),
    );
  }
  return items;
}
