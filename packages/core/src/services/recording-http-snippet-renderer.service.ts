import type { ISdkModel } from '@stainlex/sdk-model';
import type { SdkJsonHttpSnippetRenderer } from '@stainlex/sdk-json';
import type {
  HttpSnippetService,
  IHttpSnippetOutcome,
  ILocatedResourceMethod,
} from '@stainlex/writer-kit';

import { SnippetOmissionLog } from './snippet-omission-log.service.js';

/** Renders SDKJSON's curl and PowerShell snippets and keeps why each one that was left out was (R-N, F36). */
export class RecordingHttpSnippetRenderer implements SdkJsonHttpSnippetRenderer {
  /** The curl snippets left out. */
  readonly curlLog = new SnippetOmissionLog();

  /** The PowerShell snippets left out. */
  readonly powerShellLog = new SnippetOmissionLog();

  /**
   * @param httpSnippetService - writes the snippets.
   */
  constructor(private readonly httpSnippetService: HttpSnippetService) {}

  /** {@inheritDoc HttpSnippetService.renderCurl} */
  renderCurl(model: ISdkModel, located: ILocatedResourceMethod): string | null {
    const outcome = this.httpSnippetService.renderCurlSnippet(model, located);
    return this.record(this.curlLog, located, outcome);
  }

  /** {@inheritDoc HttpSnippetService.renderPowerShell} */
  renderPowerShell(model: ISdkModel, located: ILocatedResourceMethod): string | null {
    const outcome = this.httpSnippetService.renderPowerShellSnippet(model, located);
    return this.record(this.powerShellLog, located, outcome);
  }

  /** Records an outcome, but for a `document: false` method, which has no snippet to write. */
  private record(
    log: SnippetOmissionLog,
    located: ILocatedResourceMethod,
    { snippet, warnings }: IHttpSnippetOutcome,
  ): string | null {
    if (located.method.isDocumented) {
      log.record(located, snippet !== null, warnings);
    }
    return snippet;
  }
}
