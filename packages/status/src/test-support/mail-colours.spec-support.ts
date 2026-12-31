import type { MailTone } from '../enums/mail-tone.enum.js';
import type { IMailPalette } from '../interfaces/i-mail-palette.js';

/** What a colour of a mail is for: a field of its palette, or the mark of a tone. */
export type MailColourRole = Exclude<keyof IMailPalette, 'tones'> | `tone ${MailTone}`;

/** One colour in the HTML of a mail. */
export interface IMailColour {
  /** The theme it is for. */
  theme: 'dark' | 'light';
  /** The roles whose class the element has and that set this property; empty when it says none. */
  roles: MailColourRole[];
  /** The colour. */
  value: string;
}

/** The role of each class, and the property it sets. */
const rolesByClass: Readonly<Record<string, readonly [MailColourRole, string]>> = {
  'm-surface': ['surface', 'background-color'],
  'm-panel': ['panel', 'background-color'],
  'm-inset': ['inset', 'background-color'],
  'm-line': ['line', 'border'],
  'm-line-strong': ['lineStrong', 'border'],
  'm-text': ['text', 'color'],
  'm-soft': ['soft', 'color'],
  'm-muted': ['muted', 'color'],
  'm-accent': ['accent', 'color'],
  'm-button': ['button', 'background-color'],
  'm-button-line': ['buttonLine', 'border'],
  'm-on-button': ['onButton', 'color'],
};

const colourPattern = /#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\([^)]*\)/gi;

/** @returns the roles that classes give a property. */
function findRoles(classes: readonly string[], property: string): MailColourRole[] {
  return classes.flatMap((name): MailColourRole[] => {
    if (name.startsWith('m-tone-')) {
      return property === 'color' ? [`tone ${name.slice('m-tone-'.length)}` as MailColourRole] : [];
    }
    const [role, own] = rolesByClass[name] ?? [];
    return role !== undefined && property.startsWith(own ?? '-') ? [role] : [];
  });
}

/** @returns the colours of one declaration block, each with the roles of the classes. */
function listDeclared(
  classes: readonly string[],
  style: string,
): Array<Omit<IMailColour, 'theme'>> {
  return style.split(';').flatMap((declaration) => {
    const [property = '', ...rest] = declaration.split(':');
    const values = rest.join(':').match(colourPattern) ?? [];
    return values.map((value) => ({ roles: findRoles(classes, property.trim()), value }));
  });
}

/** @returns the colours of one opening tag, each with the roles of its classes. */
function listTagColours(tag: string): Array<Omit<IMailColour, 'theme'>> {
  const classes = (/ class="([^"]*)"/.exec(tag)?.[1] ?? '').split(' ');
  const [, style = ''] = / style="([^"]*)"/.exec(tag) ?? [];
  const [, ground = ''] = / bgcolor="([^"]*)"/.exec(tag) ?? [];
  return listDeclared(classes, `${style};background-color:${ground}`);
}

/**
 * Finds every colour in the HTML of a mail and says what each is for (F50, task 1798).
 *
 * @param html - the mail. A picture in an address is the team's own, and is left out.
 * @returns the colours: those of the elements, which are light, and those of the style, which are dark.
 * @throws Error when a colour stands anywhere else.
 */
export function listMailColours(html: string): IMailColour[] {
  const ownHtml = html.replaceAll(/src="data:[^"]*"/g, '').replaceAll(/&#\d+;/g, '');
  const colours: IMailColour[] = [];
  const [before = '', ...pieces] = ownHtml.split('<');
  const texts = pieces.map((piece) => {
    const end = piece.indexOf('>');
    // What is no whole opening tag stays, with any colour in it.
    if (end === -1 || !/^[a-z]/.test(piece)) return `<${piece}`;
    const found = listTagColours(piece.slice(0, end));
    colours.push(...found.map((colour) => ({ theme: 'light' as const, ...colour })));
    return piece.slice(end + 1);
  });
  const rest = [before, ...texts]
    .join('')
    .replaceAll(/\.(m-[\w-]+) \{([^}]*)\}/g, (_, name: string, style: string) => {
      const found = listDeclared([name], style);
      colours.push(...found.map((colour) => ({ theme: 'dark' as const, ...colour })));
      return '';
    });
  const strays = rest.match(colourPattern) ?? [];
  if (strays.length > 0) throw new Error(`Colours without a place: ${strays.join(', ')}`);
  return colours;
}
