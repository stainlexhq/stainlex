import { MailTone } from '../enums/mail-tone.enum.js';
import { darkMailPalette, mailColourClasses } from './mail-palettes.constant.js';

/** What a class changes: the colour of text and edges, or of a background. */
type Property = 'background-color' | 'border-color' | 'color';

/** A class and the dark value it takes, with what it changes. */
type Rule = readonly [className: string, property: Property, value: string];

const { tones, ...colours } = darkMailPalette;

const colourRules: readonly Rule[] = [
  [mailColourClasses.surface, 'background-color', colours.surface],
  [mailColourClasses.panel, 'background-color', colours.panel],
  [mailColourClasses.inset, 'background-color', colours.inset],
  [mailColourClasses.line, 'border-color', colours.line],
  [mailColourClasses.lineStrong, 'border-color', colours.lineStrong],
  [mailColourClasses.text, 'color', colours.text],
  [mailColourClasses.soft, 'color', colours.soft],
  [mailColourClasses.muted, 'color', colours.muted],
  [mailColourClasses.accent, 'color', colours.accent],
  [mailColourClasses.button, 'background-color', colours.button],
  [mailColourClasses.onButton, 'color', colours.onButton],
];

const toneRules: readonly Rule[] = Object.values(MailTone).map((tone): Rule => [
  `m-tone-${tone}`,
  'color',
  tones[tone],
]);

/** @returns one declaration of a rule: `!important`, since the mail carries its light colours inline. */
function toDeclaration([className, property, value]: Rule, prefix: string): string {
  return `${prefix}.${className} { ${property}: ${value} !important; }`;
}

/**
 * The dark colours of a mail, as the rules two kinds of program read (F50, task 1792).
 *
 * @remarks
 * Apple Mail, Outlook for Mac and Thunderbird read `prefers-color-scheme`. Outlook on the web and in its apps marks the message with
 * `data-ogsc` (text and edges) or `data-ogsb` (backgrounds) when it is dark. Gmail's own darkening is out of our hands: it
 * swaps colours by itself, and the palette is chosen to survive that.
 */
export const mailDarkStyle = [
  `@media (prefers-color-scheme: dark) {`,
  ...[...colourRules, ...toneRules].map((rule) => `  ${toDeclaration(rule, '')}`),
  `}`,
  ...[...colourRules, ...toneRules].map((rule) =>
    toDeclaration(rule, rule[1] === 'background-color' ? '[data-ogsb] ' : '[data-ogsc] '),
  ),
].join('\n');
