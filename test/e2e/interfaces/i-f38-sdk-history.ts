import type { IF38Language } from './i-f38-language.js';

/** A scratch SDK repository with a released `main`, its tag and a `next` branch (task 578). */
export interface IF38SdkHistory {
  /** The working clone. */
  readonly clonePath: string;
  /** The bare remote the clone pushes its branches and the release tag to. */
  readonly remotePath: string;
  /** The version `main` was released at, which the manifest holds and the tag `v<version>` marks. */
  readonly version: string;
  /** The language of its SDK, which decides the files a release bumps. */
  readonly language: IF38Language;
}
