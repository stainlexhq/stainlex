/** One module of a bundled Worker, as Cloudflare's local runtime takes it. */
export interface IWorkerModule {
  readonly type: 'ESModule' | 'Text';
  readonly path: string;
  readonly contents: string;
}

/** The options of Cloudflare's local runtime (`miniflare`) that the suite sets. */
export interface ILocalWorkerOptions {
  readonly modules: readonly IWorkerModule[];
  readonly compatibilityDate: string;
  readonly compatibilityFlags: readonly string[];
  readonly kvNamespaces: readonly string[];
  readonly bindings: Readonly<Record<string, string>>;
  /** Answers every request the Worker sends out, so none leaves this machine. */
  readonly outboundService: (request: Request) => Promise<Response>;
  /** Told each line of the Worker's log. */
  readonly handleStructuredLogs: (line: { readonly message: string }) => void;
}

/** What one test starts a Worker with. */
export interface IWorkerStart {
  /** Its variables and secrets. */
  readonly bindings?: Readonly<Record<string, string>>;
  /** Answers every request that the Worker sends out. */
  readonly answer: (request: Request) => Promise<Response>;
  /** Gets each line of its log. */
  readonly logLines?: string[];
  /** Whether the KV namespace is bound, as it is unless the operator forgot it. */
  readonly hasStorage?: boolean;
  /** Changes the bundled script, to store what this Worker itself never would. */
  readonly changeScript?: (script: string) => string;
}

/** The storage of a local Worker, as far as the suite reads it. */
export interface ILocalKvNamespace {
  list(): Promise<{ readonly keys: ReadonlyArray<{ readonly name: string }> }>;
  get(name: string): Promise<string | null>;
  put(name: string, value: string): Promise<void>;
}

/** A Worker that runs in Cloudflare's local runtime. */
export interface ILocalWorker {
  dispatchFetch(url: string, init?: RequestInit): Promise<Response>;
  getKVNamespace(name: string): Promise<ILocalKvNamespace>;
  dispose(): Promise<void>;
}

/** The part of `miniflare` the suite uses. It is installed only beside a generated Worker. */
export interface ILocalRuntimeModule {
  readonly Miniflare: new (options: object) => ILocalWorker;
  /** Takes the options of one Worker, as `miniflare` 4 did, and gives those of this version. */
  readonly convertV4MiniflareOptions: (options: ILocalWorkerOptions) => object;
}

/** The part of a generated Worker's `wrangler.jsonc` the suite reads. */
export interface IWranglerConfig {
  readonly compatibility_date: string;
  readonly compatibility_flags: readonly string[];
  readonly kv_namespaces: ReadonlyArray<{ readonly binding: string }>;
}
