import { DomainException } from '@stainlex/diagnostics';
import {
  ChangeActorKind,
  ChangeTargetKind,
  createStatusId,
  type IChangeText,
  type IStatusStatement,
  type IStatusStore,
  type NewMemberRole,
} from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import { memberActions } from '../constants/member-actions.constant.js';
import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IKnownMemberRow } from '../interfaces/i-known-member-row.js';
import type { IMemberNameRow } from '../interfaces/i-member-name-row.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import { buildPageChange } from './build-page-change.function.js';
import { toNameTexts } from './member-change.service.js';
import type { MemberService } from './member.service.js';

/**
 * Finds out which person of the team a sign-in belongs to (F50, design part 2 §9.3).
 *
 * @remarks
 * A person is known by the provider and its own id for them, and by nothing else. An email address counts once: for a
 * person whom an owner added and who has no way to sign in yet, and only when the provider vouches for it. Otherwise
 * whoever controls the weakest provider could get into the account of anybody whose address they know.
 *
 * What was read can be old by the time of the write. So the database refuses each write that does not hold any more, its row
 * in the change log with it, and the person is looked up once more: two sign-ins at the same moment cannot both have the
 * one place of an added person, or make the same person twice.
 */
export class MemberMatchService {
  /**
   * @param store - where the people are.
   * @param members - finds a person by their address.
   * @param clock - the only source of now.
   * @param random - for the ids of a new person and of a change.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly members: MemberService,
    private readonly clock: IClock,
    private readonly random: IRandom,
  ) {}

  /**
   * Finds the person, or makes one.
   *
   * @param identity - who came back, as a sign-in method vouches for them.
   * @param newMemberRole - `newMembers` of the method: what a person gets whom nobody added.
   * @returns the person, `member.id`.
   * @throws {SignInRefusedException} `memberDisabled`, or `knownByAnotherMethod` when their address is that of a person who
   *   has a way to sign in.
   */
  async match(identity: ISignInIdentity, newMemberRole: NewMemberRole): Promise<string> {
    return this.repeatAfterRace(() => this.matchOnce(identity, newMemberRole));
  }

  /**
   * Gives a person who is signed in one more way to sign in.
   *
   * @param identity - who came back, as the added method vouches for them. Its email address decides nothing.
   * @param memberId - the person, as their attempt and their session both say.
   * @throws {SignInRefusedException} `usedByAnotherMember`, or `memberDisabled`.
   */
  async addMethod(identity: ISignInIdentity, memberId: string): Promise<void> {
    await this.repeatAfterRace(async () => {
      const holder = await this.findByIdentity(identity);
      if (holder !== null && holder.id !== memberId) {
        throw new SignInRefusedException(SignInRefusal.usedByAnotherMember);
      }
      if (holder === null) {
        const member = await this.findById(memberId);
        await this.linkIdentity(identity, this.requireEnabled(member), '1');
      }
    });
  }

  /** Does something again when the database refused its write; a second refusal is a fault, and goes on up. */
  private async repeatAfterRace<TResult>(work: () => Promise<TResult>): Promise<TResult> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof DomainException) throw error;
      return work();
    }
  }

  private async matchOnce(
    identity: ISignInIdentity,
    newMemberRole: NewMemberRole,
  ): Promise<string> {
    const known = await this.findByIdentity(identity);
    if (known !== null) {
      return this.requireEnabled(known);
    }
    const added = identity.email === null ? null : await this.members.findByEmail(identity.email);
    if (added === null) {
      return this.addMember(identity, newMemberRole);
    }
    const memberId = this.requireEnabled(added);
    const issuers = await this.members.listIssuers(memberId);
    if (issuers.length > 0) {
      throw new SignInRefusedException(SignInRefusal.knownByAnotherMethod, null, issuers);
    }
    const hasNoMethod = 'NOT EXISTS (SELECT 1 FROM memberIdentity WHERE memberId = ?3)';
    await this.linkIdentity(identity, memberId, hasNoMethod);
    return memberId;
  }

  /** @returns the person's id; refuses one who is switched off, or is gone. */
  private requireEnabled(member: IKnownMemberRow | null): string {
    if (member?.disabledAt !== null) {
      throw new SignInRefusedException(SignInRefusal.memberDisabled);
    }
    return member.id;
  }

  private async findByIdentity({
    issuer,
    subject,
  }: ISignInIdentity): Promise<IKnownMemberRow | null> {
    const [row] = await this.store.reader.readAll<IKnownMemberRow>({
      sql: `SELECT member.id, member.role, member.disabledAt
        FROM memberIdentity JOIN member ON member.id = memberIdentity.memberId
        WHERE memberIdentity.issuer = ?1 AND memberIdentity.subject = ?2`,
      values: [issuer, subject],
    });
    return row ?? null;
  }

  private async findById(memberId: string): Promise<IKnownMemberRow | null> {
    const [row] = await this.store.reader.readAll<IKnownMemberRow>({
      sql: 'SELECT id, role, disabledAt FROM member WHERE id = ?1',
      values: [memberId],
    });
    return row ?? null;
  }

  /**
   * Gives an enabled person a way to sign in.
   *
   * @param identity - the way.
   * @param memberId - the person.
   * @param condition - what must hold for the person, `?3`, at the moment of the write. When it does not, the row would have
   *   no person, which its column refuses.
   */
  private async linkIdentity(
    { issuer, subject, name }: ISignInIdentity,
    memberId: string,
    condition: string,
  ): Promise<void> {
    const oldName = await this.readMailboxName(memberId);
    const isNamed = oldName !== null && name !== oldName;
    await this.writeLogged(
      memberId,
      memberActions.addSignInMethod,
      [{ name: 'issuer', text: issuer }, ...(isNamed ? toNameTexts({ name, oldName }) : [])],
      [
        ...(isNamed
          ? [
              {
                sql: 'UPDATE member SET name = ?1 WHERE id = ?2 AND name = ?3',
                values: [name, memberId, oldName],
              },
            ]
          : []),
        {
          sql: `INSERT INTO memberIdentity (issuer, subject, memberId)
            VALUES (?1, ?2, (SELECT id FROM member WHERE id = ?3 AND disabledAt IS NULL AND ${condition}))`,
          values: [issuer, subject, memberId],
        },
      ],
    );
  }

  /**
   * Finds out whether nobody has said yet what a person is called. Whoever came in by a link of the host has the name of
   * their mailbox, until a provider knows a better one.
   *
   * @param memberId - the person.
   * @returns that name; `null` for somebody with a name of their own.
   */
  private async readMailboxName(memberId: string): Promise<string | null> {
    const [row] = await this.store.reader.readAll<IMemberNameRow>({
      sql: "SELECT id, name FROM member WHERE id = ?1 AND name = substr(email, 1, instr(email, '@') - 1)",
      values: [memberId],
    });
    return row?.name ?? null;
  }

  /** Makes a new person. The database takes no second one with the same address or the same way to sign in. */
  private async addMember(
    { issuer, subject, name, email }: ISignInIdentity,
    role: NewMemberRole,
  ): Promise<string> {
    const id = createStatusId(this.random);
    await this.writeLogged(
      id,
      memberActions.join,
      [
        { name: 'issuer', text: issuer },
        { name: 'role', text: role },
      ],
      [
        {
          sql: `INSERT INTO member (id, name, email, role, createdAt) VALUES (?1, ?2, lower(?3), ?4, ?5)`,
          values: [id, name, email, role, this.clock.now().getTime()],
        },
        {
          sql: 'INSERT INTO memberIdentity (issuer, subject, memberId) VALUES (?1, ?2, ?3)',
          values: [issuer, subject, id],
        },
      ],
    );
    return id;
  }

  /** Makes a change that a person makes to themselves by signing in, and its row in the change log: both, or neither. */
  private async writeLogged(
    memberId: string,
    action: string,
    writtenTexts: readonly IChangeText[],
    statements: readonly IStatusStatement[],
  ): Promise<void> {
    const change = await buildPageChange(this.store.reader, this.random, {
      actor: { kind: ChangeActorKind.member, id: memberId },
      action,
      target: { kind: ChangeTargetKind.member, id: memberId },
      writtenTexts,
    });
    await this.store.outsideWrites.writeLogged(change, statements);
  }
}
