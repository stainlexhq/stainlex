import type { IStatusServerModule } from './interfaces/i-status-server-module.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import { AdminAssetService } from './services/admin-asset.service.js';
import { AdminFormService } from './services/admin-form.service.js';
import { AdminShellService } from './services/admin-shell.service.js';
import { ClosedRouteGuardService } from './services/closed-route-guard.service.js';
import { RequestHandlerService } from './services/request-handler.service.js';
import { RouteTableService } from './services/route-table.service.js';

/**
 * Builds the admin of the status page from its parts (F50, design part 1 §3).
 *
 * @param parts - the page's rules and the bound ports the services read.
 * @returns the module.
 * @remarks
 * Every route of the admin port joins the one table here, and nowhere else. Until sessions land (task 1746) the guard
 * refuses each one that needs a person or a key.
 */
export function createStatusServerModule(parts: IStatusServerModuleParts): IStatusServerModule {
  void parts;
  return {
    createAdminHandler: async (options): Promise<RequestHandlerService> => {
      const assets = await AdminAssetService.create();
      const shell = new AdminShellService(assets, new AdminFormService());
      const table = new RouteTableService([...assets.buildRoutes()]);
      return new RequestHandlerService(table, new ClosedRouteGuardService(), shell, options);
    },
  };
}
