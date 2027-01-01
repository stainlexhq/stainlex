import type { IDiagnostic } from '@stainlex/diagnostics';
import type { IHttpRequester } from '@stainlex/monitor';
import type {
  IStatusConfig,
  IStatusMailOutcome,
  IStatusReader,
  StatusConfigPart,
} from '@stainlex/status';

import type { IDnsLookup } from '../ports/dns-lookup.port.js';
import type { IHostDisk } from '../ports/host-disk.port.js';
import type { IDoctorStores } from './i-doctor-store.js';

/** What `status doctor` looks at, the same on the host and in the running server (F50, design part 3 §16.1). */
export interface IDoctorSources {
  /** The parts of `status.yml` that are right. */
  config: IStatusConfig;
  /** The parts that a fault in `status.yml` switches off. */
  offParts: readonly StatusConfigPart[];
  /** Where the server itself listens on this host, without a `/` at the end, such as `http://127.0.0.1:8080`. */
  serverUrl: string;
  /** Every fault of `status.yml`. */
  configDiagnostics: readonly IDiagnostic[];
  /** The stores, each with its own key. */
  stores: IDoctorStores;
  /** Opens the page, the admin and the stores as somebody without a key does. */
  httpRequester: IHttpRequester;
  /** Looks up who serves the names. */
  dnsLookup: IDnsLookup;
  /** Signs in to the mail server and sends nothing; left out without `email`. It never rejects. */
  checkMailLogin?: (() => Promise<IStatusMailOutcome>) | undefined;
  /** The disk that the database is on. */
  hostDisk: IHostDisk;
  /** Reads the status database; it rejects when the file cannot be used. */
  openReader: () => Promise<IStatusReader>;
}

/** One run of `status doctor`. */
export interface IDoctorOptions extends IDoctorSources {
  /** Whether a request to the admin came with `X-Forwarded-For`. Only the running server can see one. */
  isProxySeen: boolean;
}
