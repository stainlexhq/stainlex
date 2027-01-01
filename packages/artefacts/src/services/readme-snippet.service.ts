import type { ReadmeExampleName } from '@stainlex/config';
import type {
  ClientConstructionRenderService,
  ILanguageProfile,
  IMethodCall,
} from '@stainlex/writer-kit';

import { defaultResultName } from '../constants/readme-example-names.constant.js';
import { closingFence, openingFence } from '../constants/readme-fence.constant.js';
import type { IReadmeOptionExampleText } from '../interfaces/i-readme-option-example-text.js';
import type { IReadmeSectionContext } from '../interfaces/i-readme-section-context.js';
import type { IReadmeSlotCall } from '../interfaces/i-readme-slot-call.js';

/** A property name that reads as `.name`; any other reads as `['name']`. */
const identifierPattern = /^[A-Za-z_$][\w$]*$/;

/** The slot every other slot inherits from. */
const defaultSlot: ReadmeExampleName = 'default';

/**
 * Builds the pieces every README section is made of: fenced code, an example call as source text
 * and the lookup of a slot's call (F34). The client's construction statement is
 * `ClientConstructionRenderService`'s.
 */
export class ReadmeSnippetService {
  /**
   * @param languageProfile - the target's profile, which names the code fence's language.
   * @param clientConstructionRenderService - writes the client's construction.
   */
  constructor(
    private readonly languageProfile: ILanguageProfile,
    private readonly clientConstructionRenderService: ClientConstructionRenderService,
  ) {}

  /**
   * Wraps lines in a code fence in the target's language.
   *
   * @param lines - the code, without the fences.
   */
  fence(lines: readonly string[]): string {
    const opening = `${openingFence}${this.languageProfile.codeFenceLanguage}`;
    return [opening, ...lines, closingFence].join('\n');
  }

  /**
   * Finds the example the config sets for a slot itself, with no fallback to `default`.
   *
   * @param context - the section context.
   * @param slot - the slot.
   * @returns the slot's call, or `null` when the config does not set the slot.
   */
  findOwnSlotCall(context: IReadmeSectionContext, slot: ReadmeExampleName): IReadmeSlotCall | null {
    return context.slotCalls.find(({ example }) => example.name === slot) ?? null;
  }

  /**
   * Finds the call a section shows: the slot's own, or `default`'s when the config sets no such slot.
   *
   * @param context - the section context.
   * @param slot - the slot the section reads.
   * @returns the slot's call, or `null` when neither it nor `default` has one.
   */
  findSlotCall(context: IReadmeSectionContext, slot: ReadmeExampleName): IReadmeSlotCall | null {
    return this.findOwnSlotCall(context, slot) ?? this.findOwnSlotCall(context, defaultSlot);
  }

  /**
   * Renders a call as source text.
   *
   * @param call - the call.
   * @param optionsArgument - a per-request options argument to add after the call's own arguments.
   */
  renderCall(call: IMethodCall, optionsArgument?: string): string {
    const args = optionsArgument === undefined ? call.args : [...call.args, optionsArgument];
    return `${call.callee}(${args.join(', ')})`;
  }

  /**
   * Writes the lines that run a call, keep its result (`assign_to`) and log it, or the slot's
   * `response_property` of it.
   *
   * @param slotCall - the slot's call.
   */
  renderResultLines(slotCall: IReadmeSlotCall): string[] {
    const { assignTo, responseProperty } = slotCall.example;
    const result = assignTo ?? defaultResultName;
    const access = responseProperty === null ? '' : this.buildPropertyAccess(responseProperty);
    return [
      `const ${result} = await ${this.renderCall(slotCall.call)};`,
      `console.log(${result}${access});`,
    ];
  }

  /**
   * Writes the code of a section that sets an option on the client and, when the slot has a call,
   * the same option on one request.
   *
   * @param context - the section context.
   * @param slot - the slot whose call shows the per-request form.
   * @param text - the option lines of the client's construction, and the comment and options
   *   argument of the per-request call.
   */
  buildOptionExample(
    context: IReadmeSectionContext,
    slot: ReadmeExampleName,
    text: IReadmeOptionExampleText,
  ): string {
    const slotCall = this.findSlotCall(context, slot);
    const perRequest =
      slotCall === null
        ? []
        : [
            '',
            `// ${text.requestComment}`,
            `await ${this.renderCall(slotCall.call, text.requestOptions)};`,
          ];
    return this.fence([
      '// Configure the default for all requests:',
      this.clientConstructionRenderService.build(context.model, text.clientOptions),
      ...perRequest,
    ]);
  }

  /**
   * Writes the access to a response property: `.name`, or `['name']` when it is not an identifier.
   *
   * @param property - the property's wire name.
   */
  private buildPropertyAccess(property: string): string {
    return identifierPattern.test(property) ? `.${property}` : `['${property}']`;
  }
}
