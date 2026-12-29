import { createStatusId, type IStatusReader, type IStatusStatement } from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import { MemberRole } from '../enums/member-role.enum.js';
import { SignInLinkRefusal } from '../enums/sign-in-link-refusal.enum.js';
import { SignInLinkRefusedException } from '../exceptions/sign-in-link-refused.exception.js';
import type { IFoundRow } from '../interfaces/i-found-row.js';
import type { IIssuerRow } from '../interfaces/i-issuer-row.js';
import type { IKnownMemberRow } from '../interfaces/i-known-member-row.js';
import type { IListedMember } from '../interfaces/i-listed-member.js';
import type { IMemberGrant } from '../interfaces/i-member-grant.js';
import type { IMemberNameRow } from '../interfaces/i-member-name-row.js';
import type { ISignInLinkRequest } from '../interfaces/i-sign-in-link-request.js';
import { toEmailAddress } from './email-address.function.js';

/** Knows the people of the team, and whether one of them is an owner (F50, design part 2 §9.3 and §9.5). */
export class MemberService {
  private isOwnerSeen = false;

  /**
   * @param reader - reads the people.
   * @param random - the source of a new person's id.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly random: IRandom,
  ) {}

  /**
   * Says whether the page has had its first owner.
   *
   * @returns whether an owner may come in, or could since this server started.
   * @remarks
   * Every request asks. So once there is an owner the answer stays, and nothing is read any more.
   */
  async hasOwner(): Promise<boolean> {
    if (!this.isOwnerSeen) {
      this.isOwnerSeen = await this.hasOwnerBeside('');
    }
    return this.isOwnerSeen;
  }

  /**
   * Finds the person with an email address.
   *
   * @param email - the address, in any mix of capitals.
   * @returns the person; `null` when nobody has it.
   * @remarks
   * SQLite's `lower` changes the letters A to Z only, and that is wanted. JavaScript's also turns some letters of other
   * alphabets into Latin ones, so that a stranger's address could become the one of a person here.
   */
  async findByEmail(email: string): Promise<IKnownMemberRow | null> {
    const [row] = await this.reader.readAll<IKnownMemberRow>({
      sql: 'SELECT id, role, disabledAt FROM member WHERE lower(email) = lower(?1) ORDER BY id',
      values: [email],
    });
    return row ?? null;
  }

  /**
   * Reads what people are called.
   *
   * @param ids - the people, each any number of times.
   * @returns their names by their ids. Somebody who is no longer there is left out.
   */
  async readNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const rows = await this.reader.readAll<IMemberNameRow>({
      sql: 'SELECT id, name FROM member WHERE id IN (SELECT value FROM json_each(?1))',
      values: [JSON.stringify([...new Set(ids)])],
    });
    return new Map(rows.map(({ id, name }) => [id, name]));
  }

  /**
   * Lists everybody: first those who may come in, the owners before the editors and the readers, each by name.
   *
   * @returns the people of the team.
   */
  async listMembers(): Promise<IListedMember[]> {
    return this.reader.readAll<IListedMember>({
      sql: `SELECT id, name, email, role, createdAt, lastSignInAt, disabledAt FROM member
        ORDER BY disabledAt IS NOT NULL, CASE role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, lower(name), id`,
      values: [],
    });
  }

  /**
   * Finds out where a person signs in.
   *
   * @param memberId - the person, `member.id`.
   * @returns the issuers of their ways to sign in, each once.
   */
  async listIssuers(memberId: string): Promise<string[]> {
    const rows = await this.reader.readAll<IIssuerRow>({
      sql: 'SELECT DISTINCT issuer FROM memberIdentity WHERE memberId = ?1 ORDER BY issuer',
      values: [memberId],
    });
    return rows.map(({ issuer }) => issuer);
  }

  /**
   * Decides who the host means and what they may do. It writes nothing.
   *
   * @param request - the address, and the role when one was named.
   * @returns the person. Without any other owner they are the owner; else they get the named role, or keep theirs.
   * @throws {SignInLinkRefusedException} for an address that is none, for a new or disabled person without a role, and for
   *   a role that would leave the page without an owner.
   */
  async resolveGrant(request: Pick<ISignInLinkRequest, 'email' | 'role'>): Promise<IMemberGrant> {
    const email = this.requireEmail(request.email);
    const known = await this.findByEmail(email);
    const presentRole = known?.disabledAt === null ? known.role : undefined;
    const role = (await this.hasOwnerBeside(email))
      ? (request.role ?? presentRole)
      : this.requireOwnerRole(request.role);
    if (role === undefined) {
      throw new SignInLinkRefusedException(SignInLinkRefusal.roleNeeded);
    }
    const id = known?.id ?? createStatusId(this.random);
    return { id, email, role, isUnchanged: role === presentRole };
  }

  /**
   * Makes the statement that lets a person in.
   *
   * @param grant - the person.
   * @param atMs - the time of the change, in milliseconds since 1970.
   * @returns an insert. For an address that is known by then, it sets the role and lets a disabled person in again. A new
   *   person is called by the part of the address before the `@`.
   */
  toSaveStatement({ id, email, role }: IMemberGrant, atMs: number): IStatusStatement {
    return {
      sql: `INSERT INTO member (id, name, email, role, createdAt) VALUES (?1, ?2, ?3, ?4, ?5)
        ON CONFLICT (email) WHERE email IS NOT NULL DO UPDATE SET role = ?4, disabledAt = NULL`,
      values: [id, email.replace(/@.*/, ''), email, role, atMs],
    };
  }

  /** @returns the role of the only owner, unless another one was named. */
  private requireOwnerRole(namedRole: ISignInLinkRequest['role'] = MemberRole.owner): MemberRole {
    if (namedRole !== 'owner') {
      throw new SignInLinkRefusedException(SignInLinkRefusal.ownerNeeded);
    }
    return MemberRole.owner;
  }

  /** @returns whether somebody other than the person with this address is an owner who may come in. */
  private async hasOwnerBeside(email: string): Promise<boolean> {
    const [row] = await this.reader.readAll<IFoundRow>({
      sql: `SELECT EXISTS (
          SELECT 1 FROM member WHERE role = 'owner' AND disabledAt IS NULL AND email IS NOT ?1
        ) AS isFound`,
      values: [email],
    });
    return row?.isFound === 1;
  }

  /** @returns the address in the one spelling the database has. */
  private requireEmail(typedEmail: string): string {
    const email = toEmailAddress(typedEmail);
    if (email === null) {
      throw new SignInLinkRefusedException(SignInLinkRefusal.emailUnreadable);
    }
    return email;
  }
}
