/** Why a file in `emergency/` does not count, as the end of a sentence (F50, design part 1 §5.4, appendix §F). */
export const emergencyFaults = {
  unreadable: 'it cannot be read. It is damaged, or a newer stainlex wrote it.',
  tooLarge: 'it is larger than 256 KB, and stainlex writes none that large. It was not read.',
  otherPage: 'it is about another page.',
  tooFarAhead:
    'it is dated more than a day ahead. The clock of the machine that wrote it was wrong, or this one is.',
} as const;
