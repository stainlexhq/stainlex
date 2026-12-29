import { type IStatusReader, StatusMailVerdict } from '@stainlex/status';

import { emailLinkRules } from '../constants/email-link-rules.constant.js';
import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInMailNotSentException } from '../exceptions/sign-in-mail-not-sent.exception.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IInvitedMemberRow } from '../interfaces/i-invited-member-row.js';
import type { ISignInAttempt } from '../interfaces/i-sign-in-attempt.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import type { ISignInMethod } from '../ports/sign-in-method.port.js';
import type { SignInMailService } from './sign-in-mail.service.js';

/**
 * Signing in with a link by email (F50, design part 2 §9.4), for people whom an owner has added.
 *
 * @remarks
 * A mailbox is a weaker proof than a provider. So whoever signs in with a provider gets no link, unless a link was one of
 * their ways to sign in before (design part 2 §9.3).
 */
export class EmailLinkSignInMethod implements ISignInMethod {
  readonly name = emailLinkRules.method;

  /**
   * @param reader - reads the people.
   * @param mails - sends the link.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly mails: SignInMailService,
  ) {}

  /**
   * Sends the link of an attempt.
   *
   * @param attempt - the attempt of a person whom {@link findInvited} found, with their address as the database has it. Its
   *   return address is the link.
   * @returns `null`: the person goes on from their mailbox.
   * @throws {SignInMailNotSentException} when the mail provider did not take the mail.
   */
  async start({ emailAddress, returnAddress }: ISignInAttempt): Promise<null> {
    if (emailAddress === null) {
      throw new SignInRefusedException(SignInRefusal.notAllowed);
    }
    const { verdict, reason } = await this.mails.sendLink(emailAddress, returnAddress);
    if (verdict !== StatusMailVerdict.accepted) {
      throw new SignInMailNotSentException(reason ?? verdict);
    }
    return null;
  }

  /**
   * Says whose mailbox a link came to.
   *
   * @param attempt - the attempt of the link, not used before and still valid.
   * @returns the person. The database's own id for them is the subject, as a mailbox has no lasting id.
   * @throws {SignInRefusedException} `notAllowed` when the person may not sign in this way any more.
   */
  async finish({ emailAddress }: ISignInAttempt): Promise<ISignInIdentity> {
    const { id, name, email } = await this.requireInvited(emailAddress);
    return { issuer: emailLinkRules.method, subject: id, name, email };
  }

  /**
   * Finds the person who may have a link.
   *
   * @param emailAddress - the address, in any mix of capitals.
   * @returns the person; `null` when nobody has it, or they are disabled or sign in with a provider only.
   */
  async findInvited(emailAddress: string): Promise<IInvitedMemberRow | null> {
    const [member] = await this.reader.readAll<IInvitedMemberRow>({
      // SQLite's `lower` and not ours, for the reason that `MemberService.findByEmail` gives.
      sql: `SELECT id, name, email FROM member
        WHERE lower(email) = lower(?1) AND disabledAt IS NULL AND (
          NOT EXISTS (SELECT 1 FROM memberIdentity WHERE memberId = member.id)
          OR EXISTS (SELECT 1 FROM memberIdentity WHERE memberId = member.id AND issuer = ?2)
        ) ORDER BY id LIMIT 1`,
      values: [emailAddress, emailLinkRules.method],
    });
    return member ?? null;
  }

  private async requireInvited(emailAddress: string | null): Promise<IInvitedMemberRow> {
    const member = emailAddress === null ? null : await this.findInvited(emailAddress);
    if (member === null) {
      throw new SignInRefusedException(SignInRefusal.notAllowed);
    }
    return member;
  }
}
