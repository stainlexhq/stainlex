import type { Document } from 'yaml';

/** One command typed in a shell. */
export interface ICliCall {
  /** What is typed after the program's name. */
  readonly args: readonly string[];
  /** What is piped to it; nothing by default. */
  readonly input?: string | undefined;
}

/** The spec and config a user's project is staged from. */
export interface ICliProjectSource {
  /** The directory that holds the spec and `stainless.yml`. */
  readonly directory: string;
  /** The spec's file name. */
  readonly specFileName: string;
  /** `targets.go` as staged, without the surface. */
  readonly goTarget: Readonly<Record<string, string>>;
  /** Changes the vendored config where the Go target refuses it as it is; does nothing otherwise. */
  adaptConfig(config: Document): void;
}

/** One vendored spec the generated CLI is proven on (M10 task 825). */
export interface ICliFixture extends ICliProjectSource {
  /** Its directory under `test/fixtures/openapi/`. */
  readonly name: string;
  /** Its CLI's commands on the v2 surface, in the order of the config. */
  readonly commands: readonly string[];
  /** Its CLI's commands on v1 where the v1 Go SDK leaves methods out, which `--skip-unsupported` then allows. */
  readonly v1Commands?: readonly string[];
  /** The flags that give its credentials. */
  readonly credentials: readonly string[];
  /** Calls the mock server answers: a list, a create and a delete, where the config has them. */
  readonly calls: readonly ICliCall[];
}
