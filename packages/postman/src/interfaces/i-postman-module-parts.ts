import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type { IHttpRequester, ITimer } from '@stainlex/monitor';
import type { IFileSystem, IProcessRunner, IToolchain } from '@stainlex/writer-kit';

import type { ICollectionConverter } from '../ports/collection-converter.port.js';
import type { IPostmanApiModelLoader } from './i-postman-api-model-loader.js';
import type { IPostmanConverterSetupEnvironment } from './i-postman-converter-setup-environment.js';
import type { IPostmanNamingService } from './i-postman-naming-service.js';

/**
 * Everything `createPostmanModule` is built from (F49, design §2.4): the ports bound to their adapters and the
 * shared services core passes in.
 *
 * @remarks
 * Core's `postman.wiring.ts` binds every part and reuses the one `NodeHttpRequester` core builds for the monitor too; a spec
 * replaces any of them through `ICoreOptions.postmanPartOverrides`.
 */
export interface IPostmanModuleParts {
  /** Makes every exchange with the Postman API. */
  httpRequester: IHttpRequester;
  /** The one shared naming service, which the collection's auth names its variables with. */
  modelNamingService: IPostmanNamingService;
  /** The only way to wait, before a rate-limit retry. */
  timer: ITimer;
  /** Collects and formats the `Postman/*` diagnostics. */
  diagnosticsModule: IDiagnosticsModule;
  /** Loads the SDK model and the transformed spec the collection is built from, with the build's findings. */
  loadApiModel: IPostmanApiModelLoader;
  /** Converts the transformed spec into the converter's collection (`generate`). */
  converter: ICollectionConverter;
  /** Writes `generate`'s files under `--out`. */
  fileSystem: IFileSystem;
  /** Runs `npm ci` for `postman setup`; core binds its one `ChildProcessService`. */
  processRunner: IProcessRunner;
  /** Resolves stainlex's Node and npm's CLI script (`STAINLEX_TOOLCHAIN_NPM`) for `postman setup`. */
  toolchain: IToolchain;
  /** The converter directory and the registry, as core's `EnvService` resolves them. */
  converterSetupEnvironment: IPostmanConverterSetupEnvironment;
}
