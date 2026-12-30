import { MailTone } from '../enums/mail-tone.enum.js';
import type { IMailPalette } from '../interfaces/i-mail-palette.js';

/** The light values of the page's tokens (look guide §3). A mail is drawn in these, and a dark reader's program is told the others. */
export const lightMailPalette: IMailPalette = {
  surface: '#f6f9f7',
  panel: '#ffffff',
  inset: '#f0f5f2',
  line: '#dde6e1',
  lineStrong: '#c3d0c9',
  text: '#0e1a14',
  soft: '#33443b',
  muted: '#51635a',
  accent: '#0c7552',
  button: '#0e1a14',
  onButton: '#ffffff',
  tones: {
    [MailTone.ok]: '#0c7552',
    [MailTone.degraded]: '#7d5a00',
    [MailTone.partial]: '#a3470c',
    [MailTone.major]: '#b3261e',
    [MailTone.maintenance]: '#33443b',
    [MailTone.unknown]: '#7b8d83',
  },
};

/** The dark values of the page's tokens (look guide §3). */
export const darkMailPalette: IMailPalette = {
  surface: '#0a110d',
  panel: '#0f1813',
  inset: '#0a110d',
  line: '#1f2a24',
  lineStrong: '#33433a',
  text: '#e8f2ec',
  soft: '#b3c2b9',
  muted: '#9aaba1',
  accent: '#34c38f',
  button: '#e8f2ec',
  onButton: '#0a110d',
  tones: {
    [MailTone.ok]: '#34c38f',
    [MailTone.degraded]: '#d8c369',
    [MailTone.partial]: '#eda473',
    [MailTone.major]: '#ff8a7a',
    [MailTone.maintenance]: '#b3c2b9',
    [MailTone.unknown]: '#7b8d83',
  },
};

/**
 * The classes of a mail, each with what it sets. The mail carries every colour inline, so that a program which drops `<style>`
 * still shows it right; these classes only let a dark reader's program swap the same colours.
 */
export const mailColourClasses = {
  surface: 'm-surface',
  panel: 'm-panel',
  inset: 'm-inset',
  line: 'm-line',
  lineStrong: 'm-line-strong',
  text: 'm-text',
  soft: 'm-soft',
  muted: 'm-muted',
  accent: 'm-accent',
  button: 'm-button',
  buttonLine: 'm-button-line',
  onButton: 'm-on-button',
} as const;
