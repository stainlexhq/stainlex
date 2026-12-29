import { createStatusId, type IStatusStore, type NewMemberRole } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IKnownMemberRow } from '../interfaces/i-known-member-row.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';

/**
 * Finds out which person of the team a sign-in belongs to (F50, design part 2 §9.3).
 *
 * @remarks
 * A person is known by the provider and its own id for them, and by nothing else. An email address counts once: for a
 * person whom an owner added and who has no way to sign in yet, and only when the provider vouches for it. Otherwise
 * whoever controls the weakest provider could get into the account of anybody whose address they know.
 *
 * Every write repeats the condition it rests on. So two sign-ins at the same moment cannot both have the one place of an
 * added person, or make the same person twice.
 */
export class MemberMatchService {
  /**
   * @param store - where the people are.
   * @param clock - the only source of now.
   * @param random - for the id of a new person.
   */
  constructor(
    private readonly store: IStatusStore,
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
    const memberId =
      (await this.matchOnce(identity, newMemberRole)) ??
      // Another sign-in wrote first. Now its person can be read.
      (await this.matchOnce(identity, newMemberRole));
    if (memberId === null) {
      throw new SignInRefusedException(SignInRefusal.attemptOver);
    }
    return memberId;
  }

  /**
   * Gives a person who is signed in one more way to sign in.
   *
   * @param identity - who came back, as the added method vouches for them. Its email address decides nothing.
   * @param memberId - the person, as their attempt and their session both say.
   * @throws {SignInRefusedException} `usedByAnotherMember`, or `memberDisabled`.
   */
  async addMethod(identity: ISignInIdentity, memberId: string): Promise<void> {
    const { issuer, subject } = identity;
    await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO memberIdentity (issuer, subject, memberId)
          SELECT ?1, ?2, id FROM member WHERE id = ?3 AND disabledAt IS NULL
            AND NOT EXISTS (SELECT 1 FROM memberIdentity WHERE issuer = ?1 AND subject = ?2)`,
        values: [issuer, subject, memberId],
      },
    ]);
    const owner = await this.findByIdentity(identity);
    if (owner?.disabledAt !== null) {
      throw new SignInRefusedException(SignInRefusal.memberDisabled);
    }
    if (owner.id !== memberId) {
      throw new SignInRefusedException(SignInRefusal.usedByAnotherMember);
    }
  }

  /** @returns the person; `null` when somebody else's write came between the reading and the writing. */
  private async matchOnce(
    identity: ISignInIdentity,
    newMemberRole: NewMemberRole,
  ): Promise<string | null> {
    const known = await this.findByIdentity(identity);
    if (known !== null) {
      return this.requireEnabled(known);
    }
    const added = await this.findByEmail(identity.email);
    return added === null
      ? this.addMember(identity, newMemberRole)
      : this.linkAddedMember(identity, this.requireEnabled(added));
  }

  private requireEnabled({ id, disabledAt }: IKnownMemberRow): string {
    if (disabledAt !== null) {
      throw new SignInRefusedException(SignInRefusal.memberDisabled);
    }
    return id;
  }

  private async findByIdentity({
    issuer,
    subject,
  }: Pick<ISignInIdentity, 'issuer' | 'subject'>): Promise<IKnownMemberRow | null> {
    const [row] = await this.store.reader.readAll<IKnownMemberRow>({
      sql: `SELECT member.id, member.disabledAt
        FROM memberIdentity JOIN member ON member.id = memberIdentity.memberId
        WHERE memberIdentity.issuer = ?1 AND memberIdentity.subject = ?2`,
      values: [issuer, subject],
    });
    return row ?? null;
  }

  /**
   * SQLite's `lower` changes the letters A to Z only, and that is wanted. JavaScript's also turns some letters of other
   * alphabets into Latin ones, so that a stranger's address could become the one of a person here.
   */
  private async findByEmail(email: string | null): Promise<IKnownMemberRow | null> {
    if (email === null) {
      return null;
    }
    const [row] = await this.store.reader.readAll<IKnownMemberRow>({
      sql: 'SELECT id, disabledAt FROM member WHERE lower(email) = lower(?1) ORDER BY id',
      values: [email],
    });
    return row ?? null;
  }

  /** Gives an added person their first way to sign in, unless they have one. */
  private async linkAddedMember(
    { issuer, subject }: ISignInIdentity,
    memberId: string,
  ): Promise<string | null> {
    const [linkedIdentities] = await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO memberIdentity (issuer, subject, memberId)
          SELECT ?1, ?2, id FROM member WHERE id = ?3 AND disabledAt IS NULL
            AND NOT EXISTS (SELECT 1 FROM memberIdentity WHERE memberId = ?3)`,
        values: [issuer, subject, memberId],
      },
    ]);
    if (linkedIdentities === 1) {
      return memberId;
    }
    if ((await this.findByIdentity({ issuer, subject })) === null) {
      throw new SignInRefusedException(SignInRefusal.knownByAnotherMethod);
    }
    return null;
  }

  /** Makes a new person, unless one with the same identity or address was made meanwhile. */
  private async addMember(
    { issuer, subject, name, email }: ISignInIdentity,
    role: NewMemberRole,
  ): Promise<string | null> {
    const id = createStatusId(this.random);
    const [addedMembers] = await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO member (id, name, email, role, createdAt)
          SELECT ?1, ?2, lower(?3), ?4, ?5
          WHERE NOT EXISTS (SELECT 1 FROM member WHERE lower(email) = lower(?3))
            AND NOT EXISTS (SELECT 1 FROM memberIdentity WHERE issuer = ?6 AND subject = ?7)`,
        values: [id, name, email, role, this.clock.now().getTime(), issuer, subject],
      },
      {
        sql: `INSERT INTO memberIdentity (issuer, subject, memberId)
          SELECT ?1, ?2, id FROM member WHERE id = ?3`,
        values: [issuer, subject, id],
      },
    ]);
    return addedMembers === 1 ? id : null;
  }
}
