import * as Uploads from './uploads';
import { toFile } from './uploads';

export class Errors {}

export class Client {
  static inferred = Uploads.toFile;
  static written: typeof toFile = toFile;
  static errors: typeof Errors = Errors;
}
