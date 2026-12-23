/** One variable of a Postman environment file. */
export interface IPostmanEnvironmentValue {
  /** The variable's name. */
  key: string;
  /** The value; empty for a secret, which a person fills in. */
  value: string;
  /** `secret` masks the value in the app. */
  type?: 'default' | 'secret';
  /** Whether it is in effect. */
  enabled?: boolean;
}
