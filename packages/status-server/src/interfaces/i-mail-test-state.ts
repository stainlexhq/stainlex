/** The last test email, while it waits for its headers. */
export interface ISentMailTest {
  /** The secret in its unsubscribe address, by which it is known again. */
  token: string;
  /** Where it went. */
  address: string;
  /** When. */
  sentAt: number;
}

/** What is known of the test emails of the sender that `status.yml` has now (F50, design part 2 §10.2). */
export interface IMailTestState {
  /** When one passed; `null` while none has, so that nobody is sent anything. */
  passedAt: number | null;
  /** The one that waits for its headers; `null` for none. */
  waiting: ISentMailTest | null;
}
