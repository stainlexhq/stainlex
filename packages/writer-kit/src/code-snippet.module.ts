import type { ICodeSnippetParts } from './interfaces/i-code-snippet-parts.js';
import type { ILanguageProfile } from './ports/language-profile.port.js';
import { ClientConstructionRenderService } from './services/client-construction-render.service.js';
import { CodeSnippetService } from './services/code-snippet.service.js';
import { HttpSnippetService } from './services/http-snippet.service.js';
import { HttpSnippetValueService } from './services/http-snippet-value.service.js';
import { MethodCallRenderService } from './services/method-call-render.service.js';
import { PowerShellSnippetService } from './services/power-shell-snippet.service.js';
import { SnippetValueService } from './services/snippet-value.service.js';
import { TestValueLiteralService } from './services/test-value-literal.service.js';
import { createTestValueModule } from './test-value.module.js';

/**
 * Wires one target's snippet renderer (F36, D173): the shared renderers over the target's profile,
 * the test-value deriver, and the target's own reader of its request types.
 *
 * @param languageProfile - the target's profile, which writes the snippet and names the target.
 * @param createTypeReader - gives the reader of the target's types at a request's position, as its
 *   generated tests read them.
 * @returns the renderer. It is stateless, so one instance serves the whole run.
 * @remarks
 * Exported beside `createTestValueModule` for the same reason: each target module builds its own
 * before the composition root builds the writer kit's module.
 */
export function createCodeSnippetService(
  languageProfile: ILanguageProfile,
  createTypeReader: ICodeSnippetParts['createTypeReader'],
): CodeSnippetService {
  const { parts, testValueDeriverService } = createTestValueModule(languageProfile.target);
  return new CodeSnippetService({
    languageProfile,
    methodCallRenderService: new MethodCallRenderService(languageProfile),
    clientConstructionRenderService: new ClientConstructionRenderService(languageProfile),
    snippetValueService: new SnippetValueService(
      testValueDeriverService,
      parts.testValueFindingService,
    ),
    testValueFindingService: parts.testValueFindingService,
    testValueLiteralService: new TestValueLiteralService(languageProfile),
    createTypeReader,
  });
}

/** The name the HTTP snippets' test-value deriver gives its exception text: no target, the wire. */
const httpSnippetTarget = 'http';

/**
 * Wires the target-neutral curl and PowerShell snippet renderer (F36, tasks 716 and 1571): the test-value deriver over the
 * wire's types, and the README-example and derived-value rules the language snippets share.
 *
 * @returns the renderer. It is stateless, so one instance serves the whole run.
 */
export function createHttpSnippetService(): HttpSnippetService {
  const { parts, testValueDeriverService } = createTestValueModule(httpSnippetTarget);
  return new HttpSnippetService(
    new HttpSnippetValueService(
      new SnippetValueService(testValueDeriverService, parts.testValueFindingService),
    ),
    new PowerShellSnippetService(),
  );
}
