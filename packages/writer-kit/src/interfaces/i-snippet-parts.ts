import type { ISdkModel } from '@stainlex/sdk-model';

import type { ILocatedResourceMethod } from './i-located-resource-method.js';
import type { IMethodCall } from './i-method-call.js';
import type { ISnippetValueSource } from './i-snippet-value-source.js';

/**
 * What a language profile writes one method's snippet from (`ILanguageProfile.renderSnippet`, F36,
 * D173).
 *
 * @remarks
 * A profile that writes the snippet's call itself (`ILanguageProfile.hasOwnSnippetCall`, Go) writes
 * no call through the shared renderers, so `call` and `clientConstruction` are `null` for it and it writes both from
 * `located` and `valueSource` in its own forms.
 */
export interface ISnippetParts {
  /** The SDK model. */
  model: ISdkModel;
  /** The method, and the resources that reach it. */
  located: ILocatedResourceMethod;
  /** The values the call sends, asked per parameter. */
  valueSource: ISnippetValueSource;
  /** The call in README form (`MethodCallRenderService`), or `null` for a profile with its own call. */
  call: IMethodCall | null;
  /** The client's construction in README form (`ClientConstructionRenderService`), or `null` as `call` is. */
  clientConstruction: string | null;
  /** Whether the method returns a page, so the snippet loops over its items. */
  isPaginated: boolean;
  /** Whether the call streams, so the snippet loops over its events. */
  isStreamed: boolean;
}
