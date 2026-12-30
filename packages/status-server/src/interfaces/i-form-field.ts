/** What every field of a form has (F50, look guide §6). */
export interface IFormField {
  /** The name it is sent by, which is also its id: once on a screen. */
  name: string;
  /** What to fill in. */
  label: string;
  /** A line of help under the field. */
  hint?: string;
  /** What is wrong with the value that was sent. */
  error?: string;
}

/** A field for one line of text, or for several. */
export interface ITextField extends IFormField {
  /** The text in it. */
  value: string;
  /** The most characters it takes; left out where the browser must not cut off what somebody pastes. */
  maxLength?: number;
  /** Whether it may not stay empty. */
  isRequired: boolean;
  /** What it asks of the person themselves, so that their browser can fill it in; left out for everything else. */
  purpose?: 'name';
  /** Whether the person begins here. A screen has one such field at most. */
  isFirst?: boolean;
  /** An example that shows while it is empty. It never stands for the label. */
  placeholder?: string;
  /** The id of a `<datalist>` with values to choose from; anything else can be typed too. */
  suggestionsId?: string;
  /** How many lines a field for several lines shows; three when left out. */
  rowCount?: number;
  /** Whether it holds code, which is easier to read in a face where every character is as wide as the next. */
  isCode?: boolean;
}

/** A box to tick that stands by itself. */
export interface ISwitchField {
  /** The name it is sent by; nothing is sent while it is off. */
  name: string;
  /** What it does when it is on. */
  label: string;
  /** Whether it is on. */
  isOn: boolean;
}

/** A box to tick that stands by itself. */
export interface ISwitchField {
  /** The name it is sent by; nothing is sent while it is off. */
  name: string;
  /** What it does when it is on. */
  label: string;
  /** Whether it is on. */
  isOn: boolean;
}

/** One value to choose. */
export interface IFormOption {
  /** What is sent. */
  value: string;
  /** What the person reads. */
  label: string;
}

/** A field with values to choose from. */
export interface IChoiceField extends IFormField {
  /** The values, in the order they show. */
  options: readonly IFormOption[];
  /** The value or values chosen. */
  chosen: readonly string[];
  /** Whether a list may not stay at its empty value. */
  isRequired?: boolean;
}

/** A field for a file from the person's device. */
export interface IFileField extends IFormField {
  /** The kinds the browser offers, such as `image/png,image/jpeg`. What is sent is checked again by its bytes. */
  accept: string;
  /** The most bytes of the file. */
  maxBytes: number;
  /** What the script says about a larger one before it is sent. */
  tooLargeText: string;
}
