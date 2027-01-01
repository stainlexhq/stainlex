import { heldFormWords } from '../constants/held-form-words.constant.js';
import { importKeyField } from '../constants/import-rules.constant.js';
import { returnPathRules } from '../constants/return-path-rules.constant.js';
import type { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IHeldFormWords } from '../interfaces/i-held-form-words.js';
import type { IDoorOptions } from '../interfaces/i-door-options.js';
import type { IRefusalPage } from '../interfaces/i-refusal-page.js';
import type { IRefusalPageParts } from '../interfaces/i-refusal-page-parts.js';
import type { IRefusalWords } from '../interfaces/i-refusal-words.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { formTokenField } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { toSignInAddress } from './return-path.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** The texts of a sent form, each with the name of its field; a field can come several times. */
type HeldFields = ReadonlyArray<readonly [string, string]>;

/** The field by which a kept form says that a file is missing from it, also when it is kept once more. */
const lostImageField: HeldFields[number] = ['isImageLost', 'yes'];

/**
 * Finds out where the page of a refusal leads on to by itself. Somebody who opens a screen that needs a sign-in, such as by
 * the link of an alert, goes on to the sign-in at once, and from there to the screen.
 *
 * @returns the address, where there is one.
 */
function resolveNextAddress(
  status: number,
  { method }: Request,
  returnPath: string | null,
): IDoorOptions {
  return status === 401 && method === 'GET' ? { nextAddress: toSignInAddress(returnPath) } : {};
}

/**
 * Draws every page that says no (F50, look guide §4): with the menu for somebody who is signed in, else with a way to sign
 * in and to the public page.
 *
 * @remarks
 * It is also the one place that keeps what somebody wrote when their session ended meanwhile, for every form of the admin.
 * The answer to the refused form has its texts in it, so the open tab keeps them: no server, address, cookie or log does.
 * They sign in in another tab, and send the form again from this one. The token of the form is not kept. So the first time
 * a new session sends it nothing is changed: the person is asked, on a page that has the new token.
 */
export class RefusalPageService {
  /** @param parts - what the pages are drawn with. */
  constructor(private readonly parts: IRefusalPageParts) {}

  /**
   * Draws the page of a refusal.
   *
   * @param refusal - the refusal.
   * @param request - the request, its body whole and not read yet.
   * @param returnPath - the screen the request was for, as `resolveReturnPath` gave it; `null` when it has none.
   * @returns the whole page.
   */
  async render(
    { words, status }: RequestRefusedException,
    request: Request,
    returnPath: string | null,
  ): Promise<string> {
    const member = (await this.parts.sessions.readSession(request))?.member ?? null;
    const fields =
      words.heldForm === undefined || returnPath === null ? null : await this.readFields(request);
    const page =
      fields === null || words.heldForm === undefined
        ? this.buildRefusal(words, member, returnPath)
        : this.buildHeldForm(heldFormWords[words.heldForm], member, returnPath ?? '/', fields);
    const options = resolveNextAddress(status, request, returnPath);
    return (await this.renderFrame(page, member, options)).toString();
  }

  /**
   * Draws a page without asking who reads it, for when the database does not answer.
   *
   * @param words - what to say.
   * @returns the whole page.
   */
  async renderPlain(words: IRefusalWords): Promise<string> {
    return (await this.renderFrame(this.buildRefusal(words, null, null), null)).toString();
  }

  /**
   * @returns the texts of a sent form without its token; `null` when the request is no form, or has a secret in it. A file cannot be kept, so a
   *   field says that there was one.
   */
  private async readFields(request: Request): Promise<HeldFields | null> {
    if (request.method !== 'POST') return null;
    try {
      const fields = [...(await request.formData())];
      // The key of another service is typed anew: a page that has it in it could be saved, or shown to somebody else.
      if (fields.some(([name]) => name === importKeyField)) return null;
      const texts = fields.filter(
        (field): field is [string, string] =>
          typeof field[1] === 'string' && field[0] !== formTokenField,
      );
      // A browser sends a file without bytes for a field nobody filled in.
      const hasFile = fields.some(([, value]) => typeof value !== 'string' && value.size > 0);
      return hasFile ? [...texts, lostImageField] : texts;
    } catch {
      return null;
    }
  }

  private buildRefusal(
    words: IRefusalWords,
    member: ISignedInMember | null,
    returnPath: string | null,
  ): IRefusalPage {
    const { title, text, command, next } = words;
    const { shell, publicUrl } = this.parts;
    const detail = command === undefined ? '' : safeHtml`<pre tabindex="0">${command}</pre>`;
    const isSignInOffered =
      words.isSignInNext === true || (member === null && words.isWithoutSignIn !== true);
    const signIn = safeHtml`<form action="/sign-in">${shell.renderReturnField(returnPath)}<button class="button">Sign in</button></form>`;
    const publicPage =
      member !== null || publicUrl === null
        ? []
        : [
            safeHtml`<a class="button button-secondary" href="${publicUrl}">Open the public page</a>`,
          ];
    const nextButton =
      next === undefined ? [] : [safeHtml`<a class="button" href="${next.path}">${next.label}</a>`];
    return {
      title,
      text,
      detail,
      actions: [...nextButton, ...(isSignInOffered ? [signIn] : []), ...publicPage],
    };
  }

  /** @returns the page that keeps a form: with the way to a sign-in, or with the button that sends it. */
  private buildHeldForm(
    { title, text, isSignInNeeded }: IHeldFormWords,
    member: ISignedInMember | null,
    path: string,
    fields: HeldFields,
  ): IRefusalPage {
    const { forms } = this.parts;
    const signIn = safeHtml`<a class="button" href="${toSignInAddress(returnPathRules.signedInPath)}" target="_blank" rel="noopener">${heldFormWords.signIn}</a>`;
    const leave = safeHtml`<a class="button button-secondary" href="${path}">${heldFormWords.leave}</a>`;
    const inputs = fields.map(
      ([name, value]) => safeHtml`<input type="hidden" name="${name}" value="${value}">`,
    );
    // Only the page that asks has the token, and only there does the button change anything.
    const token = isSignInNeeded || member === null ? '' : forms.renderToken(member);
    const isImageLost = fields.some(([name]) => name === lostImageField[0]);
    const told = isImageLost ? `${text} ${heldFormWords.imageLost}` : text;
    const buttonClass = isSignInNeeded ? 'button button-secondary' : 'button';
    const buttonLabel = isSignInNeeded ? heldFormWords.goOn : heldFormWords.send;
    const send = safeHtml`<form method="post" action="${path}" autocomplete="off">${token}${inputs}<button class="${buttonClass}">${buttonLabel}</button></form>`;
    return {
      title,
      text: member === null ? told : `${heldFormWords.signedInAs} ${member.name}. ${told}`,
      detail: this.renderTexts(fields),
      actions: isSignInNeeded ? [signIn, send] : [send, leave],
    };
  }

  /** @returns what the person wrote, to read and to copy: every text of more than one word, as ids and choices have one. */
  private renderTexts(fields: HeldFields): SafeHtml | string {
    const texts = fields.map(([, value]) => value.trim()).filter((value) => /\s/.test(value));
    return texts.length === 0
      ? ''
      : safeHtml`<details class="held-texts"><summary>${renderIcon('chevron')}${heldFormWords.texts}</summary><div class="preview">${texts.map((text) => safeHtml`<p>${text}</p>`)}</div></details>`;
  }

  private async renderFrame(
    { title, text, detail, actions }: IRefusalPage,
    member: ISignedInMember | null,
    options: IDoorOptions = {},
  ): Promise<SafeHtml> {
    const { shell, brands, publicUrl } = this.parts;
    if (member === null) {
      return shell.renderDoor(
        title,
        safeHtml`<p class="lead">${text}</p>${detail}<div class="door-next">${actions}</div>`,
        options,
      );
    }
    const buttons = actions.length === 0 ? '' : safeHtml`<div class="actions">${actions}</div>`;
    return shell.renderScreen({
      title,
      brand: await brands.readBrand(),
      publicUrl,
      menuPath: '',
      member,
      actions: null,
      content: safeHtml`<section class="panel refusal"><div class="panel-body small"><p>${text}</p>${detail}${buttons}</div></section>`,
    });
  }
}
